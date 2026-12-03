// Which artwork a stop shows. Angular-free so it is unit-testable.
//
// A hand-curated place match wins. Otherwise a train stop draws from its line's pool (works in the
// line's colour) and a bus stop from the Chicago pool. Within a pool the pick depends only on the
// stop and the date: every stop has its own piece, it holds still for the whole day, and it moves
// on by one tomorrow.

import { ArtCatalog, Artwork } from './art-catalog';

export type ArtStop =
  | { kind: 'train'; line: string; stopId: string }
  | { kind: 'bus'; stopId: string };

/** Why this work is at this stop; the caption can say so. */
export type ArtReason = 'place' | 'line' | 'city';

export interface ArtPick {
  work: Artwork;
  reason: ArtReason;
}

/** FNV-1a. Spreads neighbouring stop ids (40380, 40390) across a pool instead of in step. */
export function hashStopId(stopId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < stopId.length; i++) {
    hash ^= stopId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Days since the epoch on the device's own calendar, so the piece changes at local midnight and
 * not at 6 or 7 pm Chicago time, which is where UTC midnight falls.
 */
export function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

export function pickArtwork(catalog: ArtCatalog | null, stop: ArtStop, date: Date): ArtPick | null {
  if (!catalog || !stop.stopId) {
    return null;
  }
  const placeId = catalog.places[stop.kind][stop.stopId];
  const place = placeId === undefined ? undefined : catalog.works[placeId];
  if (place) {
    return { work: place, reason: 'place' };
  }
  const pool = stop.kind === 'train' ? catalog.lines[stop.line] : catalog.bus;
  if (!pool?.length) {
    return null;
  }
  const work = catalog.works[pool[(hashStopId(stop.stopId) + dayNumber(date)) % pool.length]];
  return work ? { work, reason: stop.kind === 'train' ? 'line' : 'city' } : null;
}
