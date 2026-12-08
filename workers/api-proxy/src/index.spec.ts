import { describe, expect, it, vi } from 'vitest';
import { handleRequest, type Env, type Upstream } from './index';
import { feed, int, msg, str } from './gtfs-rt.test-helpers';

const ENV: Env = { CTA_BUS_KEY: 'bus-key', CTA_TRAIN_KEY: 'train-key' };
const BUS_V3 = 'https://www.ctabustracker.com/bustime/api/v3/';
const TRAIN = 'https://lapi.transitchicago.com/api/1.0/';

function get(path: string, method = 'GET'): Request {
  return new Request(`https://cta-api-proxy.example${path}`, { method });
}

function upstreamAnswering(body: unknown, status = 200) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return vi.fn<Upstream>(async () => new Response(text, { status }));
}

function utf16le(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    bytes[i * 2] = text.charCodeAt(i) & 0xff;
    bytes[i * 2 + 1] = text.charCodeAt(i) >> 8;
  }
  return bytes;
}

function calledUrl(upstream: ReturnType<typeof upstreamAnswering>): URL {
  return new URL(upstream.mock.calls[0][0]);
}

describe('bus calls go to Bus Tracker v3', () => {
  it.each([
    ['/busroutes', 'getroutes', {}],
    ['/busroutedirections?route=22', 'getdirections', { rt: '22' }],
    ['/busroutestops?route=22&direction=Northbound', 'getstops', { rt: '22', dir: 'Northbound' }],
    ['/busstoparrivals?stopId=8388', 'getpredictions', { stpid: '8388' }],
    ['/busstoparrivals?stopId=1,2,3,4,5,6,7,8,9,10', 'getpredictions', { stpid: '1,2,3,4,5,6,7,8,9,10' }],
    ['/buspatterns?route=77', 'getpatterns', { rt: '77' }],
    ['/busfollow?vehicleId=4374', 'getpredictions', { vid: '4374', tmres: 's' }]
  ])('%s asks v3 %s', async (path, call, params) => {
    const upstream = upstreamAnswering({ 'bustime-response': { prd: [] } });
    await handleRequest(get(path), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${BUS_V3}${call}?`)).toBe(true);
    expect(url.searchParams.get('key')).toBe('bus-key');
    expect(url.searchParams.get('format')).toBe('json');
    for (const [name, value] of Object.entries(params)) {
      expect(url.searchParams.get(name)).toBe(value);
    }
  });

  it('answers without the bustime-response wrapper, as node/ did', async () => {
    const directions = [{ id: 'Northbound', name: 'Northbound' }, { id: 'Southbound', name: 'Southbound' }];
    const upstream = upstreamAnswering({ 'bustime-response': { directions } });
    const response = await handleRequest(get('/busroutedirections?route=22'), ENV, upstream);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ directions });
  });

  it("passes Bus Tracker's own errors through", async () => {
    const error = [{ stpid: '8388', msg: 'No arrival times' }];
    const upstream = upstreamAnswering({ 'bustime-response': { error } });
    const response = await handleRequest(get('/busstoparrivals?stopId=8388'), ENV, upstream);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ error });
  });
});

describe('train calls go to Train Tracker 1.0', () => {
  it('asks ttarrivals for up to four stations and returns the body unchanged', async () => {
    const body = '{"ctatt":{"tmst":"2026-12-06T06:30:00","errCd":"0","eta":[]}}';
    const upstream = upstreamAnswering(body);
    const response = await handleRequest(get('/trainstoparrivals?stopId=40570,40790'), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${TRAIN}ttarrivals.aspx?`)).toBe(true);
    expect(url.searchParams.get('key')).toBe('train-key');
    expect(url.searchParams.get('mapid')).toBe('40570,40790');
    expect(url.searchParams.get('outputType')).toBe('JSON');
    expect(await response.text()).toBe(body);
  });

  it('asks ttfollow for the run', async () => {
    const upstream = upstreamAnswering('{"ctatt":{}}');
    await handleRequest(get('/trainfollow?vehicleId=1225'), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${TRAIN}ttfollow.aspx?`)).toBe(true);
    expect(url.searchParams.get('runnumber')).toBe('1225');
  });

  it('passes the station data through', async () => {
    const upstream = upstreamAnswering('{"lines":[]}');
    const response = await handleRequest(get('/traindata'), ENV, upstream);

    expect(upstream.mock.calls[0][0]).toBe('https://getcomprehensivectadata-nzqfu6lp7a-uc.a.run.app/');
    expect(await response.text()).toBe('{"lines":[]}');
  });

  it('passes a stop\'s scheduled buses through, with or without a limit', async () => {
    const upstream = upstreamAnswering('{"departures":[]}');
    const response = await handleRequest(get('/busschedule?stopId=1932&limit=3'), ENV, upstream);
    await handleRequest(get('/busschedule?stopId=1932'), ENV, upstream);

    expect(upstream.mock.calls[0][0]).toBe('https://us-central1-bus-train-tracker-cta.cloudfunctions.net/getBusSchedule?stopId=1932&limit=3');
    expect(upstream.mock.calls[0][1]).toEqual({ cache: 'no-store' });
    expect(upstream.mock.calls[1][0]).toBe('https://us-central1-bus-train-tracker-cta.cloudfunctions.net/getBusSchedule?stopId=1932');
    expect(await response.text()).toBe('{"departures":[]}');
  });

  it('refuses a scheduled-bus request with a bad stop or limit', async () => {
    const upstream = upstreamAnswering('{}');
    expect((await handleRequest(get('/busschedule'), ENV, upstream)).status).toBe(400);
    expect((await handleRequest(get('/busschedule?stopId=1932&limit=11'), ENV, upstream)).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('/timetable', () => {
  it('passes the lookup to the Firebase function, dropping empty parameters, with no caching', async () => {
    const upstream = upstreamAnswering('{"routes":[]}');
    const response = await handleRequest(get('/timetable?kind=stop&route=77,X9&stop=1932&from='), ENV, upstream);
    await handleRequest(get('/timetable?kind=ride&route=Blue&from=40890&to=40390&departs=1796700000000,1796700600000'), ENV, upstream);

    expect(upstream.mock.calls[0][0]).toBe('https://us-central1-bus-train-tracker-cta.cloudfunctions.net/getTimetable?kind=stop&route=77%2CX9&stop=1932');
    expect(upstream.mock.calls[0][1]).toEqual({ cache: 'no-store' });
    expect(upstream.mock.calls[1][0]).toContain('departs=1796700000000%2C1796700600000');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('{"routes":[]}');
  });

  it('refuses a timetable request with a bad kind, route, stop or time', async () => {
    const upstream = upstreamAnswering('{}');
    for (const path of [
      '/timetable?route=77&stop=1',
      '/timetable?kind=all&route=77',
      '/timetable?kind=stop&route=1,2,3,4,5,6,7,8,9&stop=1',
      '/timetable?kind=stop&route=77&stop=abc',
      '/timetable?kind=ride&route=Blue&from=1&to=2&after=noon',
      '/timetable?kind=late&route=77&stop=1&trips=a;b'
    ]) {
      expect((await handleRequest(get(path), ENV, upstream)).status).toBe(400);
    }
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('no caching anywhere', () => {
  it('asks CTA with cache: no-store and answers Cache-Control: no-store', async () => {
    const upstream = upstreamAnswering({ 'bustime-response': { prd: [] } });
    const response = await handleRequest(get('/busstoparrivals?stopId=8388'), ENV, upstream);

    expect(upstream.mock.calls[0][1]).toEqual({ cache: 'no-store' });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('marks errors no-store too', async () => {
    const response = await handleRequest(get('/busstoparrivals?stopId=abc'), ENV, upstreamAnswering({}));
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('failures', () => {
  it('answers 503 like node/ when CTA cannot be reached', async () => {
    const upstream = vi.fn<Upstream>(async () => { throw new Error('network'); });
    const response = await handleRequest(get('/busroutes'), ENV, upstream);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Unable to reach CTA services.' });
  });

  it('answers 503 when CTA answers with an HTTP error', async () => {
    const response = await handleRequest(get('/trainfollow?vehicleId=1225'), ENV, upstreamAnswering('oops', 500));
    expect(response.status).toBe(503);
  });

  it.each([
    '/busroutedirections',
    '/busroutestops?route=22',
    '/busroutestops?route=22&direction=North%26bound',
    '/busstoparrivals?stopId=12a',
    '/busstoparrivals?stopId=1,2,3,4,5,6,7,8,9,10,11',
    '/buspatterns',
    '/busfollow?vehicleId=',
    '/trainstoparrivals?stopId=1,2,3,4,5',
    '/trainfollow?vehicleId=12%2034',
    '/busdetours?route=22!',
    '/trainpositions?lines=Red,Blue,Brn,G,Org,P,Pink,Y,Red',
    '/gtfsrt?feed=everything',
    '/gtfsrt?feed=trips&routes=Red;Blue'
  ])('rejects %s without calling CTA', async (path) => {
    const upstream = upstreamAnswering({});
    const response = await handleRequest(get(path), ENV, upstream);

    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('returns 404 for other paths and 405 for other methods', async () => {
    const upstream = upstreamAnswering({});
    expect((await handleRequest(get('/savefavorites'), ENV, upstream)).status).toBe(404);
    expect((await handleRequest(get('/busroutes', 'POST'), ENV, upstream)).status).toBe(405);
    expect((await handleRequest(get('/busroutes', 'OPTIONS'), ENV, upstream)).status).toBe(204);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('detours, train positions and GTFS Realtime', () => {
  it.each([
    ['/busdetours', {}],
    ['/busdetours?route=22', { rt: '22' }],
    ['/busdetours?route=22&direction=Northbound', { rt: '22', rtdir: 'Northbound' }]
  ])('%s asks v3 getdetours', async (path, params) => {
    const upstream = upstreamAnswering({ 'bustime-response': { dtrs: [] } });
    const response = await handleRequest(get(path), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${BUS_V3}getdetours?`)).toBe(true);
    expect(url.searchParams.get('rt')).toBe((params as Record<string, string>).rt ?? null);
    expect(url.searchParams.get('rtdir')).toBe((params as Record<string, string>).rtdir ?? null);
    expect(await response.json()).toEqual({ dtrs: [] });
  });

  it('lets Cloudflare cache a successful getdetours answer for five minutes', async () => {
    const upstream = upstreamAnswering({ 'bustime-response': { dtrs: [] } });
    const response = await handleRequest(get('/busdetours?route=22'), ENV, upstream);
    expect(upstream.mock.calls[0][1]).toEqual({
      cf: { cacheTtlByStatus: { '200-299': 300, '300-599': 0 }, cacheEverything: true }
    });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('sends a direction to getdetours only with a route', async () => {
    const upstream = upstreamAnswering({ 'bustime-response': { dtrs: [] } });
    await handleRequest(get('/busdetours?direction=Northbound'), ENV, upstream);
    expect(calledUrl(upstream).searchParams.get('rtdir')).toBe(null);
  });

  it('/trainpositions asks Train Tracker ttpositions', async () => {
    const upstream = upstreamAnswering({ ctatt: { route: [] } });
    await handleRequest(get('/trainpositions?lines=Red,Blue'), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith(`${TRAIN}ttpositions.aspx?`)).toBe(true);
    expect(url.searchParams.get('rt')).toBe('Red,Blue');
    expect(url.searchParams.get('key')).toBe('train-key');
  });

  it('/gtfsrt decodes the feed asked for, narrowed to its routes, and is never cached', async () => {
    const bytes = feed(
      msg(2, [...str(1, 'a'), ...msg(4, [...msg(1, [...str(5, 'Red')]), ...int(9, 2)])]),
      msg(2, [...str(1, 'b'), ...msg(4, [...msg(1, [...str(5, 'Blue')])])])
    );
    const upstream = vi.fn<Upstream>(async () => new Response(bytes));
    const response = await handleRequest(get('/gtfsrt?feed=vehicles&routes=Red'), ENV, upstream);

    const url = calledUrl(upstream);
    expect(url.href.startsWith('https://transitdata.transitchicago.com/GtfsRealtime/VehiclePositions.pb?')).toBe(true);
    expect(url.searchParams.get('key')).toBe('train-key');
    expect(upstream.mock.calls[0][1]).toEqual({ cache: 'no-store' });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.json();
    expect(body.entities).toEqual([{ id: 'a', trip: { routeId: 'Red' }, occupancyStatus: 'FEW_SEATS_AVAILABLE' }]);
  });

  it('/gtfsrt uses the GTFS key when there is one', async () => {
    const upstream = vi.fn<Upstream>(async () => new Response(feed()));
    await handleRequest(get('/gtfsrt?feed=alerts'), { ...ENV, CTA_GTFS_KEY: 'gtfs-key' }, upstream);
    expect(calledUrl(upstream).searchParams.get('key')).toBe('gtfs-key');
  });

  it('/gtfsrt says a key is needed when CTA refuses both Tracker keys', async () => {
    const upstream = upstreamAnswering('no', 403);
    const response = await handleRequest(get('/gtfsrt?feed=trips'), ENV, upstream);
    expect(response.status).toBe(503);
    expect((await response.json()).needsKey).toBe(true);
    expect(upstream.mock.calls.map(call => new URL(call[0]).searchParams.get('key'))).toEqual(['train-key', 'bus-key']);
  });

  it('/gtfsrt falls back to the Bus Tracker key when CTA refuses the Train Tracker key', async () => {
    const refused = new TextEncoder().encode('<?xml version="1.0"?><TripUpdates><errCd>101</errCd><errNm>Invalid API key.</errNm></TripUpdates>');
    const upstream = vi.fn<Upstream>(async (input) =>
      new Response(new URL(input).searchParams.get('key') === 'bus-key' ? feed() : refused));
    const response = await handleRequest(get('/gtfsrt?feed=trips'), ENV, upstream);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ header: { version: '2.0', timestamp: 1765000000 }, entities: [] });
  });

  it.each([
    ['utf-8', new TextEncoder().encode('<?xml version="1.0"?><ServiceAlerts><errCd>101</errCd><errNm>Invalid API key.</errNm></ServiceAlerts>')],
    ['utf-16', utf16le('\uFEFF<?xml version="1.0" encoding="utf-16"?><ServiceAlerts><errCd>100</errCd><errNm>Required parameter</errNm></ServiceAlerts>')]
  ])('/gtfsrt says a key is needed when CTA answers a %s key error', async (_, body) => {
    const upstream = vi.fn<Upstream>(async () => new Response(body));
    const response = await handleRequest(get('/gtfsrt?feed=alerts'), ENV, upstream);
    expect(response.status).toBe(503);
    expect((await response.json()).needsKey).toBe(true);
  });

  it('/gtfsrt answers 503 when the body is not a feed', async () => {
    const upstream = vi.fn<Upstream>(async () => new Response(new Uint8Array([0x0a, 0x50, 0x01])));
    const response = await handleRequest(get('/gtfsrt?feed=trips'), ENV, upstream);
    expect(response.status).toBe(503);
  });
});
