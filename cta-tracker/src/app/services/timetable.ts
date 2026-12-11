// CTA's timetable, as the Firebase getTimetable function works it out (through the Worker's
// /timetable, no caching): last trips, how often a route runs, ride times, scheduled rides and how
// far a vehicle runs from its schedule. Angular-free so the matching and wording are unit-tested;
// the screens only fetch and draw.
//
// The timetable never stands in for live tracking: it fills in what CTA's trackers do not say, and
// every line that comes from it says so.

import { formatClockTime } from './arrival-time';

/** One way a route runs from a stop (`kind=stop`). */
export interface TimetableWay {
  dir: string;
  heads: string[];
  next: number[];
  last: number | null;
  first: number | null;
  allNight: boolean;
  /** Typical minutes between the departures in the next 45 minutes or so. */
  everyMin: number | null;
  /** The usual short and long gap in minutes when those gaps change a lot, as a rush ends. */
  everyRange?: [number, number] | null;
}

/** Minutes from a stop to each later one (`kind=along`). */
export interface TimetableAlong {
  dir: string;
  head: string;
  /** The stop the minutes are counted from. */
  from: string;
  stops: { id: string; min: number }[];
}

/** One scheduled ride between two stops (`kind=ride`). */
export interface TimetableRide {
  board: number;
  alight: number;
  head: string;
  id: string;
}

export interface TimetableRouteAnswer {
  route: string;
  known: boolean;
  mode?: 'bus' | 'train';
  ways?: (TimetableWay | TimetableAlong)[];
  rides?: (TimetableRide | null)[];
  last?: number | null;
  first?: number | null;
  trips?: { trip: string; at: number | null }[];
}

export interface TimetableResponse {
  known: boolean;
  now?: number;
  routes: TimetableRouteAnswer[];
}

/** A break in service this long means it has stopped for the night (the function's own rule). */
export const SERVICE_GAP_MS = 75 * 60_000;
const ROUTE = /^[A-Za-z0-9]{1,6}$/;
const STOP = /^\d{1,8}$/;
const TRIP = /^[A-Za-z0-9]{1,12}$/;
const MAX_ROUTES = 8;
const MAX_TRIPS = 20;

function routeList(routes: readonly string[]): string | null {
  const unique = [...new Set(routes.filter(route => ROUTE.test(route)))].slice(0, MAX_ROUTES);
  return unique.length ? unique.join(',') : null;
}

/** `kind=stop`: next, last tonight, first after and how often, each way, for the routes at a stop. */
export function timetableStopUrl(base: string, routes: readonly string[], stop: string | number): string | undefined {
  const list = routeList(routes);
  if (!list || !STOP.test(String(stop))) {
    return undefined;
  }
  return `${base}/timetable?${new URLSearchParams({ kind: 'stop', route: list, stop: String(stop) })}`;
}

/** `kind=along`: minutes from a stop to each later stop on one route; no stop times from its start. */
export function timetableAlongUrl(base: string, route: string, from?: string | number): string | undefined {
  if (!ROUTE.test(route) || (from !== undefined && !STOP.test(String(from)))) {
    return undefined;
  }
  const params = new URLSearchParams({ kind: 'along', route });
  if (from !== undefined) {
    params.set('from', String(from));
  }
  return `${base}/timetable?${params}`;
}

/** `kind=ride`, nearest the given live boarding times, or the next after a moment. */
export function timetableRideUrl(
  base: string, route: string, from: string, to: string,
  when: { departs: readonly number[] } | { after: number; limit?: number }
): string | undefined {
  if (!ROUTE.test(route) || !STOP.test(from) || !STOP.test(to)) {
    return undefined;
  }
  const params = new URLSearchParams({ kind: 'ride', route, from, to });
  if ('departs' in when) {
    const departs = when.departs.filter(ms => Number.isFinite(ms)).slice(0, 10).map(ms => String(Math.round(ms)));
    if (!departs.length) {
      return undefined;
    }
    params.set('departs', departs.join(','));
  } else {
    if (!Number.isFinite(when.after)) {
      return undefined;
    }
    params.set('after', String(Math.round(when.after)));
    params.set('limit', String(Math.min(10, Math.max(1, when.limit ?? 3))));
  }
  return `${base}/timetable?${params}`;
}

/** `kind=late`: when each trip (a bus's tatripid, a train's run) is scheduled at the stop. */
export function timetableLateUrl(
  base: string, routes: readonly string[], stop: string | number,
  trips: readonly { trip: string; at: number }[]
): string | undefined {
  const list = routeList(routes);
  const asked = trips.filter(t => TRIP.test(t.trip) && Number.isFinite(t.at)).slice(0, MAX_TRIPS);
  if (!list || !STOP.test(String(stop)) || !asked.length) {
    return undefined;
  }
  return `${base}/timetable?${new URLSearchParams({
    kind: 'late',
    route: list,
    stop: String(stop),
    trips: asked.map(t => t.trip).join(','),
    ats: asked.map(t => String(Math.round(t.at))).join(',')
  })}`;
}

/**
 * How a bus's trip is asked for in `kind=late`: its scheduled start (Bus Tracker's `stst`), since
 * CTA's timetable numbers its trips differently from Bus Tracker. Empty when the start is unknown.
 */
export function busTripKey(bus: { stst?: number | string }): string {
  const start = Number(bus.stst);
  return Number.isInteger(start) && start >= 0 && start < 1_000_000 ? `s${start}` : '';
}

/** `Forest Park` and `forest park` are one place; so are `O'Hare` and `OHare`. */
export function foldPlace(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function waysOf<T>(response: TimetableResponse | undefined, route: string): T[] {
  const answer = response?.routes?.find(r => r.route === route && r.known);
  return (answer?.ways ?? []) as T[];
}

/**
 * The way a bus panel stands for: its route's answer, in its Bus Tracker direction. Null when the
 * timetable has nothing for it.
 */
export function busWayFor(response: TimetableResponse | undefined, route: string, rtdir: string): TimetableWay | null {
  return waysOf<TimetableWay>(response, route).find(way => way.dir === rtdir) ?? null;
}

/**
 * The way a train panel stands for: among its line's ways at the station, the one headed where the
 * panel's trains mostly go (`usual`), else the one headed where any of them go.
 */
export function trainWayFor(
  response: TimetableResponse | undefined,
  route: string,
  usual: string | null,
  destinations: readonly string[]
): TimetableWay | null {
  const ways = waysOf<TimetableWay>(response, route);
  const heads = (way: TimetableWay) => way.heads.map(foldPlace);
  if (usual) {
    const found = ways.find(way => heads(way).includes(foldPlace(usual)));
    if (found) {
      return found;
    }
  }
  const folded = new Set(destinations.map(foldPlace));
  return ways.find(way => heads(way).some(head => folded.has(head))) ?? null;
}

/** "Tomorrow", a weekday, or nothing for later today, for a clock time a rider reads. */
export function dayWord(epochMs: number, nowMs: number): string {
  const day = (ms: number) => {
    const date = new Date(ms);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
  };
  const apart = day(epochMs) - day(nowMs);
  if (apart <= 0) {
    return '';
  }
  if (apart === 1) {
    return 'tomorrow';
  }
  return new Date(epochMs).toLocaleDateString('en-US', { weekday: 'long' });
}

/** A clock time with its day when it is not today: "5:02 AM tomorrow". */
export function clockWithDay(epochMs: number, nowMs: number): string {
  const day = dayWord(epochMs, nowMs);
  return day ? `${formatClockTime(epochMs)} ${day}` : formatClockTime(epochMs);
}

/**
 * The timetable's one line for a panel: how often it runs now and when the last one leaves, or,
 * once service has stopped for the night, when the first one comes. Null with nothing to say.
 *
 * "Every 8 min now. Last train 12:58 AM." / "Every 6 to 12 min now. Runs all night." / "No more trains
 * tonight. First one 5:02 AM tomorrow." How often looks only ahead, so the end of a rush is not
 * counted as the rush.
 */
export function serviceLine(way: TimetableWay | null, nowMs: number, noun: 'bus' | 'train'): string | null {
  if (!way || !way.next.length) {
    return null;
  }
  const plural = noun === 'bus' ? 'buses' : 'trains';
  if (way.next[0] - nowMs >= SERVICE_GAP_MS) {
    return `No more ${plural} for now. Next one ${clockWithDay(way.next[0], nowMs)}.`;
  }
  const parts: string[] = [];
  const range = way.everyRange;
  if (Array.isArray(range) && range.length === 2 && range.every(n => Number.isFinite(n) && n > 0) && range[1] > range[0]) {
    parts.push(`Every ${range[0]} to ${range[1]} min now`);
  } else if (way.everyMin !== null) {
    parts.push(`Every ${way.everyMin} min now`);
  }
  if (way.allNight) {
    parts.push('Runs all night');
  } else if (way.last !== null) {
    const last = `Last ${noun} ${clockWithDay(way.last, nowMs)}`;
    parts.push(way.first !== null && way.last - nowMs <= 2 * 3600_000
      ? `${last}, then ${clockWithDay(way.first, nowMs)}`
      : last);
  }
  return parts.length ? `${parts.join('. ')}.` : null;
}

/**
 * How far a vehicle runs from its schedule at this stop, in a rider's words, or null when it is
 * within a minute either way or either time is unknown.
 */
export function scheduleNote(liveMs: number, scheduledMs: number | null | undefined): string | null {
  if (scheduledMs === null || scheduledMs === undefined || !Number.isFinite(liveMs) || !Number.isFinite(scheduledMs)) {
    return null;
  }
  const minutes = Math.round((liveMs - scheduledMs) / 60_000);
  if (minutes >= 2) {
    return `${minutes} min behind schedule`;
  }
  if (minutes <= -2) {
    return `${-minutes} min ahead of schedule`;
  }
  return null;
}

/** Each asked trip's scheduled time, across every route's answer (trip numbers do not repeat). */
export function scheduledTimes(response: TimetableResponse | undefined): Map<string, number> {
  const times = new Map<string, number>();
  for (const route of response?.routes ?? []) {
    for (const trip of route.trips ?? []) {
      if (trip.at !== null && !times.has(trip.trip)) {
        times.set(trip.trip, trip.at);
      }
    }
  }
  return times;
}

/** Minutes from the asked stop to each later stop, the shortest any way gives. */
export function minutesAlong(response: TimetableResponse | undefined, route: string): Map<string, number> {
  const minutes = new Map<string, number>();
  for (const way of waysOf<TimetableAlong>(response, route)) {
    for (const stop of way.stops ?? []) {
      const known = minutes.get(stop.id);
      if (known === undefined || stop.min < known) {
        minutes.set(stop.id, stop.min);
      }
    }
  }
  return minutes;
}

/** The rides a `kind=ride` answer gives, in the order asked. */
export function ridesOf(response: TimetableResponse | undefined): (TimetableRide | null)[] {
  return response?.routes?.find(route => route.known)?.rides ?? [];
}

/**
 * For the Stops screen: minutes from the start of the route to each stop, one way (a bus's Bus
 * Tracker direction), and the stop they are counted from. Null when the timetable has none.
 */
export function minutesFromStart(
  response: TimetableResponse | undefined, route: string, dir: string
): { from: string; minutes: Map<string, number> } | null {
  const way = waysOf<TimetableAlong>(response, route).find(w => w.dir === dir);
  if (!way) {
    return null;
  }
  const minutes = new Map<string, number>([[way.from, 0]]);
  for (const stop of way.stops) {
    if (!minutes.has(stop.id)) {
      minutes.set(stop.id, stop.min);
    }
  }
  return { from: way.from, minutes };
}
