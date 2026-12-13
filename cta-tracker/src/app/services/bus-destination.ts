// The bus side of the Destination chip: which stops can be picked, and when a bus at this stop gets
// to the picked one. Angular-free so it is unit-tested; ArrivalsComponent wires it to the screen.

import type { BustimeResponse, Prd, Stop } from '../busResponse';
import { parseBusTime } from './arrival-time';
import type { DestinationOption } from './destination-search';

/** When a bus from this stop gets to the rider's chosen stop, on this device's clock. */
export interface BusDestinationEta {
  name: string;
  epochMs: number;
  rideMinutes: number;
}

/**
 * The route's stops in this direction, minus the one the rider is standing at. Bus Tracker lists
 * them by name, not along the route, which is why the picker is searchable; a stop the bus has
 * already passed can be picked and simply never gets an arrival time.
 */
export function busDestinationStops(stops: readonly Stop[] | null | undefined, originId: number | string): DestinationOption[] {
  const origin = String(originId);
  const seen = new Set<string>();
  const options: DestinationOption[] = [];
  for (const stop of stops ?? []) {
    const id = String(stop.stpid);
    if (!id || id === origin || seen.has(id)) {
      continue;
    }
    seen.add(id);
    options.push({ id, name: stop.stpnm });
  }
  return options;
}

/**
 * The same bus's prediction at the destination, or undefined when it has none (the stop is behind
 * this one, past where predictions reach, or off this trip's pattern).
 *
 * Matched on the vehicle, and on the trip when both carry one: a bus that turns around shows up at
 * the destination again on its next trip, which is not the ride the rider is waiting for. The
 * prediction must not be earlier than the one here; Bus Tracker times are to the minute, so two
 * close stops can share one.
 */
export function matchBusDestination(origin: Prd, destPrds: readonly Prd[]): Prd | undefined {
  const leaves = parseBusTime(origin.prdtm);
  if (isNaN(leaves) || !origin.vid) {
    return undefined;
  }
  let best: Prd | undefined;
  let bestTime = Infinity;
  for (const prd of destPrds) {
    if (prd.vid !== origin.vid || prd.rt !== origin.rt) {
      continue;
    }
    if (origin.tatripid && prd.tatripid && prd.tatripid !== origin.tatripid) {
      continue;
    }
    if (prd.stpid === origin.stpid) {
      continue;
    }
    const arrives = parseBusTime(prd.prdtm);
    if (arrives >= leaves && arrives < bestTime) {
      best = prd;
      bestTime = arrives;
    }
  }
  return best;
}

/**
 * When the matched bus reaches the destination, anchored to the origin's arrival on this device's
 * clock: the ride is the gap between CTA's two predicted times. A bus that is due here has no
 * countdown to anchor to, so its time is anchored to when the response landed instead.
 */
export function busDestinationEta(
  origin: Prd,
  originEpochMs: number,
  atDestination: Prd,
  name: string,
  receivedAt: number
): BusDestinationEta | undefined {
  const arrives = parseBusTime(atDestination.prdtm);
  const ride = arrives - parseBusTime(origin.prdtm);
  if (isNaN(ride)) {
    return undefined;
  }
  const epochMs = isNaN(originEpochMs)
    ? receivedAt + (arrives - parseBusTime(origin.tmstmp))
    : originEpochMs + ride;
  return isNaN(epochMs) ? undefined : { name, epochMs, rideMinutes: Math.round(ride / 60_000) };
}

/**
 * One stop's share of an answer that asked Bus Tracker for several stops at once
 * (`/busstoparrivals?stopId=here,there`), so the arrivals screen and its destination need one
 * request, not two. It reads like an answer for that stop alone: its own predictions, its own
 * errors and any error that names no stop. A stop with neither gets CTA's own "No arrival times",
 * which is what asking for it alone answers.
 */
export function busStopShare(response: BustimeResponse | undefined, stopId: number | string): BustimeResponse | undefined {
  if (!response) {
    return undefined;
  }
  const id = String(stopId);
  const prd = (response.prd ?? []).filter(p => String(p.stpid) === id);
  const error = (response.error ?? []).filter(e => !e.stpid || String(e.stpid) === id);
  if (prd.length) {
    return error.length ? { prd, error } : { prd };
  }
  return { error: error.length ? error : [{ stpid: id, msg: 'No arrival times' }] };
}

/**
 * Several stops' shares as one answer, as Bus Tracker gives for a request naming all of them:
 * every prediction, and every error once (one that names no stop is in each share).
 */
export function mergeBusShares(shares: readonly (BustimeResponse | undefined)[]): BustimeResponse {
  const prd = shares.flatMap(share => share?.prd ?? []);
  const seen = new Set<string>();
  const error = shares.flatMap(share => share?.error ?? []).filter(e => {
    const key = `${e.stpid ?? ''}|${e.msg ?? ''}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
  return { ...(prd.length ? { prd } : {}), ...(error.length ? { error } : {}) };
}

/** The stops a `/busstoparrivals?stopId=` request names, or null for any other URL. */
export function busArrivalsStops(url: string): string[] | null {
  const match = /\/busstoparrivals\?stopId=(\d+(?:,\d+)*)$/.exec(url);
  return match ? match[1].split(',') : null;
}
