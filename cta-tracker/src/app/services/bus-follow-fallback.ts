// Follow-a-bus when CTA loses the bus by id.
//
// Bus Tracker's getpredictions by vehicle id sometimes answers "No data found for parameter" while
// the same bus is still listed in the arrivals at the stops ahead of it. When that happens the follow
// screen asks for the arrivals at up to ten stops along the bus's route and keeps only this bus.
//
// Bus Tracker's stop list is sorted by name, so the order of the stops comes from the route's
// patterns (getpatterns), which list every stop in the order a bus serves it. The window of stops:
// until we know where the bus is, the ten stops up to and including the rider's stop; once the bus
// shows up, the ten stops starting at the first one it has not reached yet, so the window moves
// along with the bus and past the rider's stop.
//
// Angular-free and unit-tested.

import type { Prd } from '../busResponse';

/** Bus Tracker's getpredictions takes ten stops at most, and the fallback asks for no more. */
export const FALLBACK_STOP_LIMIT = 10;

/** One point of a v3 pattern: a stop (`typ` "S") or a waypoint ("W") with no stop id. */
export interface PatternPoint {
  seq: number;
  typ: string;
  stpid?: string | number;
  stpnm?: string;
  pdist?: number;
}

/** One v3 pattern: one way a bus runs the route in one direction. Detour patterns carry `dtrid`. */
export interface BusPattern {
  pid: number | string;
  rtdir: string;
  pt: PatternPoint[];
  dtrid?: string;
}

export interface PatternsResponse {
  ptr?: BusPattern[];
  error?: { msg: string }[];
}

export interface PatternStop {
  stpid: string;
  stpnm: string;
}

/**
 * The patterns with their stops alone, which is all the fallback reads. CTA sends every waypoint and
 * coordinate too (about 110 KB for route 77), and the phone keeps this for a day.
 */
export function slimPatterns(response: PatternsResponse): PatternsResponse {
  if (!response.ptr) {
    return response;
  }
  return {
    ptr: response.ptr.map(pattern => ({
      pid: pattern.pid,
      rtdir: pattern.rtdir,
      ...(pattern.dtrid && { dtrid: pattern.dtrid }),
      pt: (pattern.pt ?? [])
        .filter(point => point.typ === 'S')
        .map(point => ({ seq: point.seq, typ: point.typ, stpid: point.stpid, stpnm: point.stpnm }))
    }))
  };
}

/** A pattern's stops in the order the bus serves them; waypoints and repeats left out. */
export function stopsOf(pattern: BusPattern): PatternStop[] {
  const points = [...(pattern.pt ?? [])].sort((a, b) => a.seq - b.seq);
  const stops: PatternStop[] = [];
  const seen = new Set<string>();
  for (const point of points) {
    const stpid = point.stpid === undefined || point.stpid === null ? '' : String(point.stpid);
    if (point.typ !== 'S' || !stpid || seen.has(stpid)) {
      continue;
    }
    seen.add(stpid);
    stops.push({ stpid, stpnm: point.stpnm ?? '' });
  }
  return stops;
}

/**
 * The stops, in route order, of the pattern in `direction` that serves `stopId`. A regular pattern
 * is preferred over a detour one, and among several (short turns, branches) the one with the most
 * stops, since it covers every bus that serves the stop. Empty when no pattern serves it.
 */
export function patternStops(
  response: PatternsResponse | null | undefined,
  direction: string,
  stopId: string
): PatternStop[] {
  const wanted = direction.trim().toLowerCase();
  const serving = (response?.ptr ?? [])
    .filter(pattern => (pattern.rtdir ?? '').trim().toLowerCase() === wanted)
    .map(pattern => ({ detour: !!pattern.dtrid, stops: stopsOf(pattern) }))
    .filter(candidate => candidate.stops.some(stop => stop.stpid === stopId));
  serving.sort((a, b) => Number(a.detour) - Number(b.detour) || b.stops.length - a.stops.length);
  return serving[0]?.stops ?? [];
}

/**
 * Which stops to ask for, at most `FALLBACK_STOP_LIMIT`. `busNextStopId` is the first stop the bus
 * still had a prediction for last time, if any: the window starts there. Otherwise it ends at the
 * rider's stop, `fromStopId`, since the bus was on its way there. Empty when neither is on the route.
 */
export function fallbackWindow(stops: PatternStop[], fromStopId: string, busNextStopId?: string): string[] {
  const ids = stops.map(stop => stop.stpid);
  const next = busNextStopId ? ids.indexOf(busNextStopId) : -1;
  if (next >= 0) {
    return ids.slice(next, next + FALLBACK_STOP_LIMIT);
  }
  const from = ids.indexOf(fromStopId);
  if (from < 0) {
    return [];
  }
  return ids.slice(Math.max(0, from - FALLBACK_STOP_LIMIT + 1), from + 1);
}

/**
 * This bus's predictions among the stops' arrivals, in route order, one per stop: what the follow
 * screen would have listed for these stops.
 */
export function busAtStops(predictions: Prd[] | undefined, vehicleId: string, window: string[]): Prd[] {
  const order = new Map(window.map((stpid, index) => [stpid, index]));
  const byStop = new Map<string, Prd>();
  for (const prediction of predictions ?? []) {
    const stpid = String(prediction.stpid);
    if (String(prediction.vid) !== vehicleId || !order.has(stpid)) {
      continue;
    }
    const kept = byStop.get(stpid);
    if (!kept || prediction.prdtm < kept.prdtm) {
      byStop.set(stpid, prediction);
    }
  }
  return [...byStop.values()].sort((a, b) => order.get(String(a.stpid))! - order.get(String(b.stpid))!);
}

/**
 * Where the window should start next time: the first stop the bus still has a prediction for. When
 * the bus is not among the arrivals at all, the previous start is kept rather than guessed at.
 */
export function nextWindowStart(found: Prd[], previous?: string): string | undefined {
  return found.length ? String(found[0].stpid) : previous;
}

/** The newest `tmstmp` among the bus's predictions: when CTA last heard from it. */
export function lastHeard(found: Prd[]): string {
  return found.reduce((latest, prediction) => (prediction.tmstmp > latest ? prediction.tmstmp : latest), '');
}
