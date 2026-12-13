// How many requests the app sends CTA's proxies on a few typical screens, over a few minutes.
// Each screen is built with Angular's real injector, its real services and a counting HTTP backend
// that answers with made-up CTA data, then run on a faked clock. Nothing is rendered and nothing
// reaches the network. Run by hand: `npm run requests:count` (MINUTES=10 to run longer, JSON_OUT=path
// to save the counts). It is not part of `npm test`, which stays Angular-free.
//
// The made-up answers are timed from the faked clock, so vehicles keep coming and never pass, and a
// screen asks for the same things all the way through.

import '@angular/compiler';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef, EnvironmentInjector, ErrorHandler, Injector, PLATFORM_ID, Type, createEnvironmentInjector, inject,
  provideZonelessChangeDetection, runInInjectionContext, ɵINJECTOR_SCOPE as INJECTOR_SCOPE
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import {
  HttpBackend, HttpClient, HttpEvent, HttpRequest, HttpResponse, provideHttpClient
} from '@angular/common/http';
import { ActivatedRoute, NavigationEnd, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { writeFileSync } from 'node:fs';

import { ArrivalsComponent } from '../../src/app/arrivals/arrivals.component';
import { TrainArrivalsComponent } from '../../src/app/train-arrivals/train-arrivals.component';
import { FollowVehicleComponent } from '../../src/app/follow-vehicle/follow-vehicle.component';
import { TrainFollowComponent } from '../../src/app/train-follow/train-follow.component';
import { TripComponent } from '../../src/app/trip/trip.component';
import { OngoingTripComponent } from '../../src/app/ongoing-trip/ongoing-trip.component';
import { BusService } from '../../src/app/services/bus.service';
import { TrainService } from '../../src/app/services/train.service';
import { FavoritesService } from '../../src/app/services/favorites.service';

const MINUTES = +(process.env['MINUTES'] ?? 5);
/** Monday 14 Dec 2026, 2 PM in Chicago. */
const START = Date.parse('2026-12-14T20:00:00Z');

// ── A browser, as far as these screens need one ──

const store = new Map<string, string>();
const localStorageFake = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, String(value)),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: (index: number) => [...store.keys()][index] ?? null,
  get length() { return store.size; }
};

class FakeDocument extends EventTarget {
  visibilityState: 'visible' | 'hidden' = 'visible';
  get hidden(): boolean { return this.visibilityState === 'hidden'; }
  readonly documentElement = { toggleAttribute() {}, setAttribute() {}, removeAttribute() {}, style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {} } };
  readonly body = this.documentElement;
  readonly head = this.documentElement;
  getElementById(): null { return null; }
  querySelector(): null { return null; }
  querySelectorAll(): never[] { return []; }
  createElement(): object { return { setAttribute() {}, style: {} }; }
}

const g = globalThis as Record<string, unknown>;
g['localStorage'] = localStorageFake;
g['sessionStorage'] = localStorageFake;
g['window'] = globalThis;
g['matchMedia'] = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

// ── Made-up CTA answers ──

const pad = (n: number) => String(n).padStart(2, '0');
/** Chicago wall clock (UTC-6 in December) as Bus Tracker writes it: "20261214 14:08". */
function busTime(ms: number): string {
  const d = new Date(ms - 6 * 3_600_000);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
/** As Train Tracker writes it, in Chicago: "2026-12-14T14:08:00". */
function trainTime(ms: number): string {
  return new Date(ms - 6 * 3_600_000).toISOString().slice(0, 19);
}

const BUS_STOPS: Record<string, string> = { 1: 'Clark & Diversey', 2: 'Clark & Belmont', 3: 'Clark & Addison' };
/** A bus every 8 minutes at stop 1 from 2:03 PM, numbered from 1234; each takes 15 minutes from one stop to the next. */
const BUS_EVERY_MIN = 8;

function busPrd(stopId: string, vid: string, trip: string, at: number) {
  const now = Date.now();
  const minutes = Math.round((at - now) / 60_000);
  return {
    tmstmp: busTime(now), typ: 'A', stpnm: BUS_STOPS[stopId] ?? `Stop ${stopId}`, stpid: stopId, vid,
    dstp: Math.max(0, minutes) * 1500, rt: '22', rtdd: '22', rtdir: 'Northbound', des: 'Howard', prdtm: busTime(at),
    tablockid: '22 -701', tatripid: trip, stst: 50_000, dly: false, prdctdn: minutes <= 1 ? 'DUE' : String(minutes),
    zone: '', dyn: 0, flagstop: 0
  };
}

/** When bus number `index` (0 for #1234) reaches a stop. */
function busAt(index: number, stopId: string): number {
  return START + (3 + index * BUS_EVERY_MIN + (+stopId - 1) * 15) * 60_000;
}

/** The next three buses still to reach a stop. */
function busesAt(stopId: string) {
  const now = Date.now();
  let index = 0;
  while (busAt(index, stopId) < now - 30_000) {
    index++;
  }
  return [index, index + 1, index + 2].map(i => busPrd(stopId, String(1234 + i), String(101 + i), busAt(i, stopId)));
}

/** The stops a bus still has to reach. */
function busAhead(vid: string) {
  const index = +vid - 1234;
  return ['1', '2', '3'].filter(stopId => busAt(index, stopId) >= Date.now() - 30_000)
    .map(stopId => busPrd(stopId, vid, String(101 + index), busAt(index, stopId)));
}

const STATIONS: Record<string, string> = { 40570: 'California', 40670: 'Western', 40590: 'Damen' };
/** A train every 7 minutes at California from 2:02 PM, numbered from run 123; 3 minutes per station. */
const TRAIN_EVERY_MIN = 7;

function trainEta(staId: string, rn: string, at: number) {
  const now = Date.now();
  return {
    staId, stpId: `3${staId}`, staNm: STATIONS[staId] ?? 'Station', stpDe: 'Service toward Forest Park',
    rn, rt: 'Blue', destSt: '30077', destNm: 'Forest Park', trDr: '5', prdt: trainTime(now),
    arrT: trainTime(at), isApp: at - now <= 60_000 ? '1' : '0', isSch: '0', isDly: '0', isFlt: '0',
    flags: null, lat: '41.92', lon: '-87.70', heading: '130'
  };
}

function trainAt(index: number, staId: string): number {
  return START + (2 + index * TRAIN_EVERY_MIN + Object.keys(STATIONS).indexOf(staId) * 3) * 60_000;
}

function trainsAt(staId: string) {
  let index = 0;
  while (trainAt(index, staId) < Date.now() - 30_000) {
    index++;
  }
  return [index, index + 1, index + 2].map(i => trainEta(staId, String(123 + i), trainAt(i, staId)));
}

function trainAhead(rn: string) {
  const index = +rn - 123;
  return Object.keys(STATIONS).filter(staId => trainAt(index, staId) >= Date.now() - 30_000)
    .map(staId => trainEta(staId, rn, trainAt(index, staId)));
}

const TRAIN_DATA = {
  lines: [{ route_id: 'Blue', name: 'Blue Line', color: '00A1DE', text_color: 'FFFFFF' }],
  stations: {
    40570: { name: 'California', latitude: 41.9219, longitude: -87.6972 },
    40670: { name: 'Western', latitude: 41.9162, longitude: -87.6873 },
    40590: { name: 'Damen', latitude: 41.9097, longitude: -87.6776 }
  },
  stopSequences: { Blue: { line: 'Blue', stops: ['40570', '40670', '40590'] } },
  lastUpdated: '2026-12-14'
};
const STOP_LIST = {
  stops: Object.entries(BUS_STOPS).map(([stpid, stpnm], i) => ({ stpid, stpnm, lat: 41.93 + i * 0.01, lon: -87.64 }))
};
const PATTERNS = {
  ptr: [{
    pid: 1, ln: 30000, rtdir: 'Northbound',
    pt: Object.entries(BUS_STOPS).map(([stpid, stpnm], i) =>
      ({ seq: i + 1, typ: 'S', stpid, stpnm, lat: 41.93 + i * 0.01, lon: -87.64, pdist: i * 3000 }))
  }]
};

function answer(url: URL): unknown {
  const q = url.searchParams;
  const ids = (q.get('stopId') ?? '').split(',').filter(Boolean);
  switch (url.pathname) {
    case '/busstoparrivals':
      return { prd: ids.flatMap(busesAt) };
    case '/busfollow':
      return { prd: busAhead(q.get('vehicleId')!) };
    case '/trainstoparrivals':
      return {
        ctatt: {
          tmst: trainTime(Date.now()), errCd: '0', errNm: null,
          eta: ids.flatMap(trainsAt)
        }
      };
    case '/trainfollow':
      return {
        ctatt: {
          tmst: trainTime(Date.now()), errCd: '0', errNm: null, position: { lat: '41.92', lon: '-87.70', heading: '130' },
          eta: trainAhead(q.get('vehicleId')!)
        }
      };
    case '/traindata': return TRAIN_DATA;
    case '/busroutes': return { routes: [{ rt: '22', rtnm: 'Clark', rtclr: '#000', rtdd: '22' }] };
    case '/busroutestops': return STOP_LIST;
    case '/buspatterns': return PATTERNS;
    case '/busdetours': return { dtrs: [] };
    case '/busschedule': return { known: true, departures: [] };
    case '/timetable': return { routes: [] };
    case '/alerts': return { CTAAlerts: { TimeStamp: '2026-12-14T14:00:00', ErrorCode: '50', ErrorMessage: null } };
    default: return {};
  }
}

/** Every request, as "path" or "path?kind=" for the timetable, in the order sent. */
let sent: string[] = [];
/** What went wrong inside a screen; a flow with any fails, so a count never hides a broken screen. */
let errors: unknown[] = [];

class CountingBackend implements HttpBackend {
  handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    const url = new URL(request.urlWithParams);
    const kind = url.searchParams.get('kind');
    sent.push(url.host.startsWith('cta-alerts') ? '/alerts' : url.pathname + (kind ? `?kind=${kind}` : ''));
    // Answers land a little later, as they would over the network.
    return new Observable(subscriber => {
      const timer = setTimeout(() => {
        subscriber.next(new HttpResponse({ status: 200, url: request.urlWithParams, body: answer(url) }));
        subscriber.complete();
      }, 150);
      return () => clearTimeout(timer);
    });
  }
}

// ── Building and running a screen ──

interface Screen {
  component: Type<unknown>;
  params?: Record<string, string>;
  query?: Record<string, string>;
}

interface Flow {
  name: string;
  screens: Screen[];
  url: string;
  storage?: Record<string, unknown>;
  /** The phone goes in a pocket a few seconds in, with the screen still open. */
  hidden?: boolean;
  /** Called every second, after the screens have updated: for a rider's taps, and checks along the way. */
  each?: (screens: Shown[], second: number) => void;
  /** Checks on what the screens show at the end, so a count never comes from a screen showing nothing. */
  check?: (screens: Shown[]) => void;
}

/** A screen as the checks read it: its signals by name. */
type Shown = Record<string, (...args: unknown[]) => unknown>;

function routeFor(screen: Screen): unknown {
  const paramMap = convertToParamMap(screen.params ?? {});
  const queryParamMap = convertToParamMap(screen.query ?? {});
  return {
    paramMap: new BehaviorSubject(paramMap),
    queryParamMap: new BehaviorSubject(queryParamMap),
    snapshot: { paramMap, queryParamMap }
  };
}

async function run(flow: Flow): Promise<string[]> {
  vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  store.clear();
  for (const [key, value] of Object.entries(flow.storage ?? {})) {
    store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  sent = [];
  errors = [];
  const document = new FakeDocument();
  g['document'] = document;
  const events = new Subject<unknown>();
  const root = createEnvironmentInjector([
    { provide: INJECTOR_SCOPE, useValue: 'root' },
    provideZonelessChangeDetection(),
    { provide: ErrorHandler, useValue: { handleError: (error: unknown) => errors.push(error) } },
    provideHttpClient(),
    { provide: HttpBackend, useClass: CountingBackend },
    { provide: PLATFORM_ID, useValue: 'browser' },
    { provide: DOCUMENT, useValue: document },
    { provide: Router, useValue: { url: flow.url, events, navigate: () => Promise.resolve(true) } },
    // Constructor-injected services: the test build emits no decorator metadata for them.
    { provide: BusService, useFactory: () => new BusService(inject(HttpClient)) },
    { provide: TrainService, useFactory: () => new TrainService(inject(HttpClient)) },
    { provide: FavoritesService, useFactory: () => new FavoritesService(inject(HttpClient)) }
  ], Injector.NULL as unknown as EnvironmentInjector);
  const appRef = root.get(ApplicationRef);
  const shown = flow.screens.map(screen => {
    const injector = createEnvironmentInjector([{ provide: ActivatedRoute, useValue: routeFor(screen) }], root);
    return runInInjectionContext(injector, () => new screen.component()) as Shown;
  });
  events.next(new NavigationEnd(1, flow.url, flow.url));
  const tick = () => { try { appRef.tick(); } catch { /* a view-less screen can trip over rendering hooks */ } };
  tick();
  for (let second = 0; second < MINUTES * 60; second++) {
    if (flow.hidden && second === 5) {
      document.visibilityState = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    }
    await vi.advanceTimersByTimeAsync(1_000);
    tick();
    flow.each?.(shown, second);
  }
  flow.check?.(shown);
  root.destroy();
  vi.useRealTimers();
  return sent;
}

// ── The flows ──

const busParams = { route: '22', direction: 'Northbound', stopId: '1', stopName: 'Clark & Diversey' };
const favoriteBus = (dest?: string) =>
  ({ route: '22', stopId: 1, stopName: 'Clark & Diversey', direction: 'Northbound', type: 'bus', ...(dest && { destStationId: dest }) });
const trip = {
  type: 'trip', id: 'commute', name: 'To work',
  legs: [
    { mode: 'bus', route: '22', direction: 'Northbound', boardId: '1', boardName: 'Clark & Diversey', alightId: '2', alightName: 'Clark & Belmont' },
    { mode: 'train', route: 'Blue', direction: '', boardId: '40570', boardName: 'California', alightId: '40590', alightName: 'Damen' }
  ],
  transferFeet: [800]
};
// Two buses: the 22 from stop 1 to stop 2, then on from stop 3 to stop 4 a short walk away.
const twoBusTrip = {
  type: 'trip', id: 'two-buses', name: 'Two buses',
  legs: [
    { mode: 'bus', route: '22', direction: 'Northbound', boardId: '1', boardName: 'Clark & Diversey', alightId: '2', alightName: 'Clark & Belmont' },
    { mode: 'bus', route: '22', direction: 'Northbound', boardId: '3', boardName: 'Clark & Addison', alightId: '4', alightName: 'Stop 4' }
  ],
  transferFeet: [300]
};
// One train: the Blue Line from California to Damen.
const trainTrip = {
  type: 'trip', id: 'by-train', name: 'By train',
  legs: [{ mode: 'train', route: 'Blue', direction: '', boardId: '40570', boardName: 'California', alightId: '40590', alightName: 'Damen' }],
  transferFeet: []
};
// Waiting at California for run 124.
const waitingForTrain = {
  tripId: 'by-train', legIndex: 0, vehicleId: '124', startedAt: START, waiting: true, boardAt: START + 7 * 60_000
};
// On bus #1233, which left stop 1 at 1:55 PM and reaches stop 2 at 2:10 PM.
const riding = { tripId: 'commute', legIndex: 0, vehicleId: '1233', startedAt: START - 5 * 60_000 };
// Waiting at stop 1 for bus #1235, due there at 2:11 PM.
const waiting = { tripId: 'commute', legIndex: 0, vehicleId: '1235', startedAt: START, waiting: true, boardAt: START + 11 * 60_000 };
const savedLists = {
  'busroutestops?route=22&direction=Northbound': STOP_LIST, 'savedAt:busroutestops?route=22&direction=Northbound': String(START),
  'buspatterns?route=22': PATTERNS, 'savedAt:buspatterns?route=22': String(START),
  'traindata': TRAIN_DATA, 'savedAt:traindata': String(START)
};
const followBus: Screen = { component: FollowVehicleComponent, params: { vehicleId: '1233' }, query: { from: '1', rt: '22', dir: 'Northbound', des: 'Howard' } };

const trainArrivals: Screen = { component: TrainArrivalsComponent, params: { routeId: 'Blue', stationId: '40570', stationName: 'California' } };
const favoriteTrain = { route: 'Blue', stopId: 40570, stopName: 'California', direction: '', type: 'train' };
const trainsListed = (screen: Shown) => (screen['arrivalGroups']() as unknown[] | null) ?? [];

const busesListed = (screen: Shown) => (screen['vehicles']() as { destination?: unknown }[] | null) ?? [];

const FLOWS: Flow[] = [
  { name: 'Bus arrivals', url: '/arrivals/22', screens: [{ component: ArrivalsComponent, params: busParams }],
    storage: { ...savedLists, favorites: [favoriteBus()] },
    check: ([arrivals]) => expect(busesListed(arrivals).length).toBeGreaterThan(0) },
  { name: 'Bus arrivals, destination picked', url: '/arrivals/22', screens: [{ component: ArrivalsComponent, params: busParams }],
    storage: { ...savedLists, favorites: [favoriteBus('2')] },
    check: ([arrivals]) => expect(busesListed(arrivals).some(bus => bus.destination)).toBe(true) },
  { name: 'Bus arrivals, destination picked a minute in', url: '/arrivals/22', screens: [{ component: ArrivalsComponent, params: busParams }],
    storage: { ...savedLists, favorites: [favoriteBus()] },
    each: ([arrivals], second) => {
      if (second === 60) {
        arrivals['setDestination']('2');
      }
      // The buses stay listed while the first answer with the destination loads.
      if (second >= 5) {
        expect(busesListed(arrivals).length).toBeGreaterThan(0);
      }
    },
    check: ([arrivals]) => expect(busesListed(arrivals).some(bus => bus.destination)).toBe(true) },
  { name: 'Bus arrivals, phone in a pocket', url: '/arrivals/22', screens: [{ component: ArrivalsComponent, params: busParams }],
    storage: { ...savedLists, favorites: [favoriteBus()] }, hidden: true },
  { name: 'Train arrivals, destination picked', url: '/train-arrivals/Blue', screens: [trainArrivals],
    storage: { ...savedLists, favorites: [{ ...favoriteTrain, destStationId: '40590' }] },
    check: ([arrivals]) => expect(trainsListed(arrivals).length).toBeGreaterThan(0) },
  { name: 'Train arrivals, destination picked a minute in', url: '/train-arrivals/Blue', screens: [trainArrivals],
    storage: { ...savedLists, favorites: [favoriteTrain] },
    each: ([arrivals], second) => {
      if (second === 60) {
        arrivals['setDestination']('40590');
      }
      // The trains stay listed while the first answer with the destination loads.
      if (second >= 5) {
        expect(trainsListed(arrivals).length).toBeGreaterThan(0);
      }
    } },
  { name: 'Follow a bus', url: '/follow/1233', screens: [followBus], storage: { ...savedLists },
    check: ([follow]) => expect(follow['predictions']()).toBeTruthy() },
  { name: 'Follow a train', url: '/train-follow/123', screens: [{ component: TrainFollowComponent, params: { runNumber: '123' }, query: { from: '40570', rt: 'Blue' } }],
    storage: { ...savedLists } },
  { name: 'Trip screen, riding the bus', url: '/trip/commute', screens: [{ component: TripComponent, params: { id: 'commute' } }],
    storage: { ...savedLists, favorites: [trip], 'trip-active-ride': riding } },
  { name: 'Trip screen, two buses', url: '/trip/two-buses', screens: [{ component: TripComponent, params: { id: 'two-buses' } }],
    storage: { ...savedLists, favorites: [twoBusTrip] } },
  { name: 'Trip screen, two buses, and arrivals at its first stop', url: '/arrivals/22',
    screens: [{ component: TripComponent, params: { id: 'two-buses' } }, { component: ArrivalsComponent, params: busParams }],
    storage: { ...savedLists, favorites: [favoriteBus(), twoBusTrip] },
    check: ([, arrivals]) => expect(busesListed(arrivals).length).toBeGreaterThan(0) },
  { name: 'Trip screen, one train', url: '/trip/by-train', screens: [{ component: TripComponent, params: { id: 'by-train' } }],
    storage: { ...savedLists, favorites: [trainTrip] } },
  { name: 'Trip screen, one train, and arrivals at its station', url: '/train-arrivals/Blue',
    screens: [{ component: TripComponent, params: { id: 'by-train' } }, trainArrivals],
    storage: { ...savedLists, favorites: [favoriteTrain, trainTrip] },
    check: ([, arrivals]) => expect(trainsListed(arrivals).length).toBeGreaterThan(0) },
  { name: 'Trip pill, train arrivals where it is waited for', url: '/train-arrivals/Blue',
    screens: [{ component: OngoingTripComponent }, trainArrivals],
    storage: { ...savedLists, favorites: [favoriteTrain, trainTrip], 'trip-active-ride': waitingForTrain },
    check: ([pill, arrivals]) => {
      expect(pill['glance']()).toBeTruthy();
      expect(trainsListed(arrivals).length).toBeGreaterThan(0);
    } },
  { name: 'Trip pill, following the bus being ridden', url: '/follow/1233', screens: [{ component: OngoingTripComponent }, followBus],
    storage: { ...savedLists, favorites: [trip], 'trip-active-ride': riding },
    check: ([pill, follow]) => {
      expect(pill['glance']()).toBeTruthy();
      expect(follow['predictions']()).toBeTruthy();
    } },
  { name: 'Trip pill, arrivals where it is waited for', url: '/arrivals/22',
    screens: [{ component: OngoingTripComponent }, { component: ArrivalsComponent, params: busParams }],
    storage: { ...savedLists, favorites: [favoriteBus('2'), trip], 'trip-active-ride': waiting },
    check: ([pill, arrivals]) => {
      expect(pill['glance']()).toBeTruthy();
      expect(busesListed(arrivals).length).toBeGreaterThan(0);
    } }
];

const results: { flow: string; total: number; counts: Record<string, number> }[] = [];

describe(`requests over ${MINUTES} minutes`, () => {
  for (const flow of FLOWS) {
    it(flow.name, async () => {
      const requests = await run(flow);
      expect(errors.map(String)).toEqual([]);
      const counts: Record<string, number> = {};
      for (const path of requests) {
        counts[path] = (counts[path] ?? 0) + 1;
      }
      results.push({ flow: flow.name, total: requests.length, counts });
      expect(requests.length).toBeGreaterThan(0);
    });
  }

  afterAll(() => {
    const lines = [`Requests to CTA's proxies over ${MINUTES} minutes:`, ''];
    for (const { flow, total, counts } of results) {
      lines.push(`${String(total).padStart(4)}  ${flow}`);
      for (const [path, n] of Object.entries(counts).sort()) {
        lines.push(`        ${String(n).padStart(3)}  ${path}`);
      }
    }
    console.log(lines.join('\n'));
    if (process.env['JSON_OUT']) {
      writeFileSync(process.env['JSON_OUT'], JSON.stringify(results, null, 2));
    }
  });
});
