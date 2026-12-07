// Where a trip can connect: the stops and stations within a walk of where the rider gets off. It is
// worked out from coordinates the app already keeps on the phone (every train station, and the stop
// lists of the bus routes the rider has opened), so nothing is asked of the network and nothing is
// written for a particular corner. Angular-free so it is unit-tested.

import type { BustimeResponse } from '../../busResponse';
import type { CTAComprehensiveData } from '../../trainResponse';
import { TRAIN_ROUTE_ID_TO_LINE_NAME } from '../../trainResponse';
import { haversineFeet } from '../distance';
import { TripMode, walkMinutesFor } from './trip';

export interface CandidateStop {
  mode: TripMode;
  route: string;
  /** Bus direction; empty for a train. */
  direction: string;
  stopId: string;
  stopName: string;
  lat: number;
  lon: number;
}

export interface Candidate extends CandidateStop {
  feet: number;
  walkMinutes: number;
}

/** Half a mile: about a ten-minute walk once streets are counted. */
export const NEARBY_FEET = 2640;

const LINE_NAME_TO_ROUTE_ID: Record<string, string> = Object.fromEntries(
  Object.entries(TRAIN_ROUTE_ID_TO_LINE_NAME).map(([id, name]) => [name, id]));

/** Every station on every line, once per line it serves. */
export function trainCandidates(data: CTAComprehensiveData | null | undefined): CandidateStop[] {
  if (!data?.stopSequences || !data.stations) {
    return [];
  }
  const out: CandidateStop[] = [];
  for (const [key, sequence] of Object.entries(data.stopSequences)) {
    const route = LINE_NAME_TO_ROUTE_ID[sequence?.line ?? key] ?? LINE_NAME_TO_ROUTE_ID[key];
    if (!route) {
      continue;
    }
    for (const stopId of new Set(sequence.stops ?? [])) {
      const station = data.stations[stopId];
      if (station && Number.isFinite(station.latitude) && Number.isFinite(station.longitude)) {
        out.push({ mode: 'train', route, direction: '', stopId, stopName: station.name, lat: station.latitude, lon: station.longitude });
      }
    }
  }
  return out;
}

/** The prefix BusService saves a direction's stop list under. */
export const BUS_STOPS_KEY_PREFIX = 'busroutestops?';

/** The route and direction a saved stop list is for, from its key; null for any other key. */
export function busListKey(key: string): { route: string; direction: string } | null {
  if (!key.startsWith(BUS_STOPS_KEY_PREFIX)) {
    return null;
  }
  const params = new URLSearchParams(key.slice(BUS_STOPS_KEY_PREFIX.length));
  const route = params.get('route');
  const direction = params.get('direction');
  return route && direction ? { route, direction } : null;
}

/** The stops of every saved bus stop list. A list that does not parse is skipped. */
export function busCandidates(saved: readonly { key: string; value: string | null }[]): CandidateStop[] {
  const out: CandidateStop[] = [];
  for (const { key, value } of saved) {
    const list = busListKey(key);
    if (!list || !value) {
      continue;
    }
    let response: BustimeResponse;
    try {
      response = JSON.parse(value) as BustimeResponse;
    } catch {
      continue;
    }
    for (const stop of response?.stops ?? []) {
      const lat = Number(stop.lat);
      const lon = Number(stop.lon);
      if (stop.stpid && Number.isFinite(lat) && Number.isFinite(lon)) {
        out.push({ mode: 'bus', ...list, stopId: String(stop.stpid), stopName: stop.stpnm, lat, lon });
      }
    }
  }
  return out;
}

/**
 * The connections within `radiusFeet` of where the rider gets off, nearest first: one stop for
 * each bus route and direction, one station for each train line (the nearest), leaving out the
 * route the rider is already on.
 */
export function nearbyConnections(
  from: { lat: number; lon: number },
  all: readonly CandidateStop[],
  ridingOn: { mode: TripMode; route: string; direction: string },
  radiusFeet = NEARBY_FEET
): Candidate[] {
  const best = new Map<string, Candidate>();
  for (const stop of all) {
    if (stop.mode === ridingOn.mode && stop.route === ridingOn.route
      && (stop.mode === 'train' || stop.direction === ridingOn.direction)) {
      continue;
    }
    const feet = haversineFeet(from.lat, from.lon, stop.lat, stop.lon);
    if (!Number.isFinite(feet) || feet > radiusFeet) {
      continue;
    }
    const key = `${stop.mode}|${stop.route}|${stop.direction}`;
    const current = best.get(key);
    if (!current || feet < current.feet) {
      best.set(key, { ...stop, feet, walkMinutes: walkMinutesFor(feet, stop.mode) });
    }
  }
  return [...best.values()].sort((a, b) => a.feet - b.feet || a.route.localeCompare(b.route));
}
