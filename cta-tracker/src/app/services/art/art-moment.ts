// The art's wording, the soonest arrival it is shown beside, and the size it hangs at.
// Angular-free so it is unit-testable.
//
// The piece is on the wall for as long as the stop is open. It does not come and go with the
// wait: a picture that appears and leaves moves the arrivals under the rider's thumb.

import { ArtReason } from './art-picker';

export type ArtVehicle = 'train' | 'bus';

/** One listed arrival, as both screens already show it: a countdown label and where it is going. */
export interface Upcoming {
  /** `'DUE'`, or whole minutes as text. Anything else (a bus's `'DLY'`) has no usable time. */
  countdown: string;
  destination: string;
}

export interface NextArrival {
  minutes: number;
  destination: string;
}

function plural(vehicle: ArtVehicle): string {
  return vehicle === 'bus' ? 'buses' : 'trains';
}

/** A listed countdown as minutes: 0 for `'DUE'`, null for anything that is not a number. */
export function countdownMinutes(countdown: string): number | null {
  if (countdown === 'DUE') {
    return 0;
  }
  return /^\d+$/.test(countdown) ? Number(countdown) : null;
}

/** The soonest arrival with a usable time, or null when nothing listed has one. */
export function soonestArrival(upcoming: ReadonlyArray<Upcoming>): NextArrival | null {
  let next: NextArrival | null = null;
  for (const item of upcoming) {
    const minutes = countdownMinutes(item.countdown);
    if (minutes !== null && (next === null || minutes < next.minutes)) {
      next = { minutes, destination: item.destination };
    }
  }
  return next;
}

/** The strip pinned over the gallery view, so opening the art never hides the arrival. */
export function nextArrivalLine(vehicle: ArtVehicle, next: NextArrival | null): string {
  if (next === null) {
    return `No ${plural(vehicle)} listed right now`;
  }
  const what = next.destination ? `${vehicle === 'train' ? 'Train' : 'Bus'} to ${next.destination}` : `Next ${vehicle}`;
  return next.minutes === 0 ? `${what} is due` : `${what} in ${next.minutes} min`;
}

/** Why this work is at this stop, for the caption. */
export function reasonLine(reason: ArtReason, lineName: string): string {
  switch (reason) {
    case 'place': return 'Chosen for this stop: it comes from a building nearby.';
    case 'line': return lineName ? `Chosen for the ${lineName}'s colour.` : 'Chosen for this line\'s colour.';
    case 'city': return 'Made in Chicago, or about it.';
  }
}

/** The picture's area on the wall, in square CSS pixels, whatever its shape. */
export const HUNG_AREA = 9200;
export const HUNG_MAX_WIDTH = 116;
export const HUNG_MAX_HEIGHT = 132;
export const HUNG_MIN_SIDE = 44;

/**
 * The size a work hangs at in the stop header. Works keep their own proportions and are given
 * the same area, so a tall panel and a wide frieze carry the same weight on the wall and neither
 * is cropped to a square. The caps keep an extreme shape from crowding the stop's name.
 */
export function hungSize(width: number, height: number): { width: number; height: number } {
  const aspect = width > 0 && height > 0 ? width / height : 1;
  let w = Math.sqrt(HUNG_AREA * aspect);
  let h = w / aspect;
  if (w > HUNG_MAX_WIDTH) {
    w = HUNG_MAX_WIDTH;
    h = w / aspect;
  }
  if (h > HUNG_MAX_HEIGHT) {
    h = HUNG_MAX_HEIGHT;
    w = h * aspect;
  }
  return { width: Math.round(Math.max(HUNG_MIN_SIDE, w)), height: Math.round(Math.max(HUNG_MIN_SIDE, h)) };
}
