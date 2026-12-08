// Serves the web app's bus and train calls straight from CTA, in place of the App Engine server in
// node/. The paths, query parameters and response bodies match node/bus.js and node/train.js, so
// the app only changes its base URL. The differences: buses come from Bus Tracker v3 (node used v2
// for everything but /busfollow), every CTA call is https, and the keys are Worker secrets.
//
// Detours are the one thing cached: Cloudflare keeps CTA's getdetours answer for five minutes per
// route and direction (`DETOUR_CACHE`), since detours change rarely. Everything else is asked fresh on
// every request (`cache: 'no-store'`). Every answer to the app carries `Cache-Control: no-store`, so the
// browser never keeps a copy.

import { decodeFeed, type FeedKind } from './gtfs-rt';

export interface Env {
  CTA_BUS_KEY: string;
  CTA_TRAIN_KEY: string;
  /** CTA's GTFS Realtime key; without it the Train and then the Bus Tracker key are tried. */
  CTA_GTFS_KEY?: string;
}

export type Upstream = (input: string, init?: RequestInit) => Promise<Response>;

const BUS_URL = 'https://www.ctabustracker.com/bustime/api/v3';
// Train Tracker 1.0 is still CTA's newest train API (docs revised Aug 2024).
const TRAIN_URL = 'https://lapi.transitchicago.com/api/1.0';
// The station and line list node/train.js passes through; not a CTA API.
const TRAIN_DATA_URL = 'https://getcomprehensivectadata-nzqfu6lp7a-uc.a.run.app/';
// A stop's next scheduled buses, from CTA's GTFS schedule, which the same Firebase project saves
// twice a month (the-cta-tracker's functions). Not a CTA API, and not live.
const BUS_SCHEDULE_URL = 'https://us-central1-bus-train-tracker-cta.cloudfunctions.net/getBusSchedule';
const TIMETABLE_URL = 'https://us-central1-bus-train-tracker-cta.cloudfunctions.net/getTimetable';
// CTA's GTFS Realtime feeds, which CTA labels as beta testing. Protocol buffers, decoded here.
const GTFS_RT_URL = 'https://transitdata.transitchicago.com/GtfsRealtime';
const GTFS_RT_FEEDS: Record<FeedKind, string> = {
  trips: 'TripUpdates.pb',
  vehicles: 'VehiclePositions.pb',
  alerts: 'ServiceAlerts.pb'
};
const GTFS_KEY_REFUSED = 'CTA did not accept the GTFS Realtime key.';

const ALLOWED_METHODS = 'GET, OPTIONS';
const UNREACHABLE = 'Unable to reach CTA services.';

// Bus routes (22, X9, J14), direction ids ("Northbound"), and the numeric stop, vehicle and run ids.
const ROUTE_PATTERN = /^[A-Za-z0-9]{1,6}$/;
const DIRECTION_PATTERN = /^[A-Za-z0-9 ]{1,40}$/;
const ID_PATTERN = /^\d{1,8}$/;
// Bus Tracker's getpredictions takes up to ten stop ids at once.
const BUS_STOPS_PATTERN = /^\d{1,8}(,\d{1,8}){0,9}$/;
// Train Tracker takes up to four comma-separated station map ids (or stop ids) at once.
const TRAIN_STOPS_PATTERN = /^\d{1,8}(,\d{1,8}){0,3}$/;
// ttpositions takes up to eight line codes (Red, Blue, Brn, G, Org, P, Pink, Y).
const TRAIN_LINES_PATTERN = /^[A-Za-z]{1,5}(,[A-Za-z]{1,5}){0,7}$/;
// Bus detours: the route alone, or the route and one of its direction ids; empty means all routes.
const OPTIONAL_ROUTE_PATTERN = /^([A-Za-z0-9]{1,6})?$/;
const OPTIONAL_DIRECTION_PATTERN = /^([A-Za-z0-9 ]{1,40})?$/;
const FEED_PATTERN = /^(trips|vehicles|alerts)$/;
// How many scheduled departures to ask for, 1 to 10; empty for the function's default.
const OPTIONAL_LIMIT_PATTERN = /^([1-9]|10)?$/;
// GTFS route ids: up to ten bus routes or train lines, or empty for all of them.
// Timetable lookups (the Firebase getTimetable function): what to ask, up to eight routes (a Loop
// station has six lines), stop numbers, epoch-ms times and trip or run numbers. Every one but kind
// and route may be empty.
const TIMETABLE_KIND_PATTERN = /^(stop|along|ride|late)$/;
const TIMETABLE_ROUTES_PATTERN = /^[A-Za-z0-9]{1,6}(,[A-Za-z0-9]{1,6}){0,7}$/;
const OPTIONAL_ID_PATTERN = /^(\d{1,8})?$/;
const OPTIONAL_TIMES_PATTERN = /^(\d{12,14}(,\d{12,14}){0,19})?$/;
const OPTIONAL_TRIPS_PATTERN = /^([A-Za-z0-9]{1,12}(,[A-Za-z0-9]{1,12}){0,19})?$/;
const GTFS_ROUTES_PATTERN = /^([A-Za-z0-9]{1,6}(,[A-Za-z0-9]{1,6}){0,9})?$/;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOWED_METHODS,
  'Access-Control-Allow-Headers': 'Content-Type, Cache-Control',
  'Access-Control-Max-Age': '86400'
};

const NO_STORE: RequestInit = { cache: 'no-store' };

/** Cloudflare's own cache for CTA's detours answer: five minutes, successful answers only. */
export const DETOUR_CACHE_SECONDS = 300;
const DETOUR_CACHE = {
  cf: { cacheTtlByStatus: { '200-299': DETOUR_CACHE_SECONDS, '300-599': 0 }, cacheEverything: true }
} as RequestInit;

type Params = Record<string, string>;

/** One path of the app's API: which query parameters it needs, and how it calls CTA. */
interface ApiRoute {
  params: Record<string, RegExp>;
  call: (query: Params, env: Env, upstream: Upstream) => Promise<Response>;
}

const ROUTES: Record<string, ApiRoute> = {
  '/busroutes': {
    params: {},
    call: (_, env, upstream) => bus('getroutes', {}, env, upstream)
  },
  '/busroutedirections': {
    params: { route: ROUTE_PATTERN },
    call: (q, env, upstream) => bus('getdirections', { rt: q.route }, env, upstream)
  },
  // v3 wants the direction's id here; for CTA the id is the English name ("Northbound").
  '/busroutestops': {
    params: { route: ROUTE_PATTERN, direction: DIRECTION_PATTERN },
    call: (q, env, upstream) => bus('getstops', { rt: q.route, dir: q.direction }, env, upstream)
  },
  // One stop for the arrivals screen, or up to ten for follow-a-bus when CTA loses the bus by id.
  '/busstoparrivals': {
    params: { stopId: BUS_STOPS_PATTERN },
    call: (q, env, upstream) => bus('getpredictions', { stpid: q.stopId }, env, upstream)
  },
  // Seconds in the timestamps, as node/bus.js asked for; the Holiday Bus reads them.
  '/busfollow': {
    params: { vehicleId: ID_PATTERN },
    call: (q, env, upstream) => bus('getpredictions', { vid: q.vehicleId, tmres: 's' }, env, upstream)
  },
  // Every stop pattern of a route, in route order (getstops lists stops by name). The app keeps a
  // copy for a day, like its stop lists; nothing is cached here.
  '/buspatterns': {
    params: { route: ROUTE_PATTERN },
    call: (q, env, upstream) => bus('getpatterns', { rt: q.route }, env, upstream)
  },
  '/trainstoparrivals': {
    params: { stopId: TRAIN_STOPS_PATTERN },
    call: (q, env, upstream) => train('ttarrivals.aspx', { mapid: q.stopId }, env, upstream)
  },
  '/trainfollow': {
    params: { vehicleId: ID_PATTERN },
    call: (q, env, upstream) => train('ttfollow.aspx', { runnumber: q.vehicleId }, env, upstream)
  },
  // Active and recently ended detours. rtdir needs rt, as v3 requires.
  '/busdetours': {
    params: { route: OPTIONAL_ROUTE_PATTERN, direction: OPTIONAL_DIRECTION_PATTERN },
    call: (q, env, upstream) => {
      const params: Params = {};
      if (q.route) {
        params.rt = q.route;
        if (q.direction) {
          params.rtdir = q.direction;
        }
      }
      return bus('getdetours', params, env, upstream, DETOUR_CACHE);
    }
  },
  '/trainpositions': {
    params: { lines: TRAIN_LINES_PATTERN },
    call: (q, env, upstream) => train('ttpositions.aspx', { rt: q.lines }, env, upstream)
  },
  // A GTFS Realtime feed decoded to JSON, narrowed to the routes asked for.
  '/gtfsrt': {
    params: { feed: FEED_PATTERN, routes: GTFS_ROUTES_PATTERN },
    call: (q, env, upstream) => gtfsRealtime(q.feed as FeedKind, q.routes, env, upstream)
  },
  '/traindata': {
    params: {},
    call: (_, __, upstream) => passThrough(TRAIN_DATA_URL, upstream)
  },
  // The app asks only when a stop has no live arrivals.
  '/busschedule': {
    params: { stopId: ID_PATTERN, limit: OPTIONAL_LIMIT_PATTERN },
    call: (q, _, upstream) => {
      const url = new URL(BUS_SCHEDULE_URL);
      url.searchParams.set('stopId', q.stopId);
      if (q.limit) {
        url.searchParams.set('limit', q.limit);
      }
      return passThrough(url.toString(), upstream);
    }
  },
  // CTA's timetable: last trips, how often, ride times, scheduled rides and lateness. No caching.
  '/timetable': {
    params: {
      kind: TIMETABLE_KIND_PATTERN,
      route: TIMETABLE_ROUTES_PATTERN,
      stop: OPTIONAL_ID_PATTERN,
      from: OPTIONAL_ID_PATTERN,
      to: OPTIONAL_ID_PATTERN,
      departs: OPTIONAL_TIMES_PATTERN,
      after: OPTIONAL_TIMES_PATTERN,
      limit: OPTIONAL_LIMIT_PATTERN,
      trips: OPTIONAL_TRIPS_PATTERN,
      ats: OPTIONAL_TIMES_PATTERN
    },
    call: (q, _, upstream) => {
      const url = new URL(TIMETABLE_URL);
      for (const [name, value] of Object.entries(q)) {
        if (value) {
          url.searchParams.set(name, value);
        }
      }
      return passThrough(url.toString(), upstream);
    }
  }
};

export async function handleRequest(request: Request, env: Env, upstream: Upstream): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const route = ROUTES[url.pathname];
  if (!route) {
    return jsonError(404, 'Not found.');
  }
  if (request.method !== 'GET') {
    return jsonError(405, 'Method not allowed.', { Allow: ALLOWED_METHODS });
  }

  const query: Params = {};
  for (const [name, pattern] of Object.entries(route.params)) {
    const value = url.searchParams.get(name) ?? '';
    if (!pattern.test(value)) {
      return jsonError(400, `Invalid ${name}.`);
    }
    query[name] = value;
  }

  try {
    return await route.call(query, env, upstream);
  } catch {
    // Same status and body node/ answered when CTA could not be reached.
    return jsonError(503, UNREACHABLE);
  }
}

/** Bus Tracker v3, answered without its `bustime-response` wrapper, as node/bus.js did. */
async function bus(call: string, params: Params, env: Env, upstream: Upstream, init: RequestInit = NO_STORE): Promise<Response> {
  const url = new URL(`${BUS_URL}/${call}`);
  url.searchParams.set('key', env.CTA_BUS_KEY);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  url.searchParams.set('format', 'json');

  const response = await upstream(url.toString(), init);
  if (init !== NO_STORE) {
    console.log(`${call} cache: ${response.headers.get('cf-cache-status') ?? 'none'}`);
  }
  if (!response.ok) {
    return jsonError(503, UNREACHABLE);
  }
  const body = await response.json() as { 'bustime-response'?: unknown };
  const bustime = body['bustime-response'];
  if (!bustime) {
    return jsonError(503, UNREACHABLE);
  }
  return json(JSON.stringify(bustime));
}

/** Train Tracker, answered exactly as CTA sent it, as node/train.js did. */
async function train(call: string, params: Params, env: Env, upstream: Upstream): Promise<Response> {
  const url = new URL(`${TRAIN_URL}/${call}`);
  url.searchParams.set('key', env.CTA_TRAIN_KEY);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  url.searchParams.set('outputType', 'JSON');
  return passThrough(url.toString(), upstream);
}

async function gtfsRealtime(feed: FeedKind, routes: string, env: Env, upstream: Upstream): Promise<Response> {
  // CTA hands out GTFS Realtime keys separately. Until one is set as CTA_GTFS_KEY, try the Train and
  // Bus Tracker keys in turn, in case CTA accepts either for these feeds.
  const keys = env.CTA_GTFS_KEY ? [env.CTA_GTFS_KEY] : [env.CTA_TRAIN_KEY, env.CTA_BUS_KEY];
  for (const key of keys) {
    const url = new URL(`${GTFS_RT_URL}/${GTFS_RT_FEEDS[feed]}`);
    url.searchParams.set('key', key);
    const response = await upstream(url.toString(), NO_STORE);
    if (response.status === 401 || response.status === 403) {
      continue;
    }
    if (!response.ok) {
      return jsonError(503, UNREACHABLE);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    // CTA answers errors with HTTP 200 and a short XML body (in UTF-16), as Train Tracker does:
    // errCd 100 is a missing key and 101 an invalid one.
    const ctaError = xmlError(bytes);
    if (ctaError) {
      console.log(`gtfsrt ${feed}: CTA error ${ctaError.code} ${ctaError.name}`);
      if (ctaError.code === '100' || ctaError.code === '101') {
        continue;
      }
      return jsonError(503, ctaError.name || UNREACHABLE);
    }
    const wanted = new Set(routes ? routes.split(',') : []);
    try {
      return json(JSON.stringify(decodeFeed(bytes, feed, wanted)));
    } catch {
      // CTA answered with something that is not a GTFS Realtime feed (an error page, a cut-off body).
      return jsonError(503, UNREACHABLE);
    }
  }
  return json(JSON.stringify({ error: GTFS_KEY_REFUSED, needsKey: true }), 503);
}

/** CTA's XML error body, if that is what came back instead of a feed. */
export function xmlError(bytes: Uint8Array): { code: string; name: string } | null {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0);
  const text = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(bytes.subarray(0, 2048)).replace(/^\uFEFF/, '');
  if (!text.startsWith('<')) {
    return null;
  }
  const code = /<errCd>([^<]*)<\/errCd>/.exec(text)?.[1] ?? '';
  const name = /<errNm>([^<]*)<\/errNm>/.exec(text)?.[1] ?? '';
  return { code, name };
}

async function passThrough(url: string, upstream: Upstream): Promise<Response> {
  const response = await upstream(url, NO_STORE);
  if (!response.ok) {
    return jsonError(503, UNREACHABLE);
  }
  return json(await response.text());
}

function json(body: string, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra
    }
  });
}

function jsonError(status: number, message: string, extra: Record<string, string> = {}): Response {
  return json(JSON.stringify({ error: message }), status, extra);
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env, (input, init) => fetch(input, init));
  }
} satisfies ExportedHandler<Env>;
