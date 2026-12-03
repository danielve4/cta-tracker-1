// When the art plate shows, and what it says. Angular-free so it is unit-testable.
//
// The plate is scaled to the wait: it appears when there is time to look and leaves when the
// vehicle is close, so it never competes with the arrival the rider came for.

import { ArtReason } from './art-picker';

/** The plate appears once the soonest arrival is at least this far off... */
export const ART_SHOW_MINUTES = 4;
/**
 * ...and leaves when it is this close. The gap between the two keeps the plate from flickering
 * when a prediction wobbles around one threshold between 30-second refreshes.
 */
export const ART_HIDE_MINUTES = 2;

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

function minutesOf(countdown: string): number | null {
  if (countdown === 'DUE') {
    return 0;
  }
  return /^\d+$/.test(countdown) ? Number(countdown) : null;
}

/** The soonest arrival with a usable time, or null when nothing listed has one. */
export function soonestArrival(upcoming: ReadonlyArray<Upcoming>): NextArrival | null {
  let next: NextArrival | null = null;
  for (const item of upcoming) {
    const minutes = minutesOf(item.countdown);
    if (minutes !== null && (next === null || minutes < next.minutes)) {
      next = { minutes, destination: item.destination };
    }
  }
  return next;
}

/**
 * Whether the plate should be showing, given whether it was. With nothing listed there is
 * nothing to compete with, so it shows.
 */
export function nextArtShowing(wasShowing: boolean, next: NextArrival | null): boolean {
  if (next === null) {
    return true;
  }
  return wasShowing ? next.minutes > ART_HIDE_MINUTES : next.minutes >= ART_SHOW_MINUTES;
}

/** The plate's third line: how long there is to look. */
export function waitLine(vehicle: ArtVehicle, next: NextArrival | null): string {
  return next === null
    ? `No ${plural(vehicle)} listed right now. Time for a look.`
    : `Next ${vehicle} in ${next.minutes} min. Time for a look.`;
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
