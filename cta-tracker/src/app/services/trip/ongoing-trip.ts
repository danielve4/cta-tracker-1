// A trip under way, seen from anywhere in the app. The trip screen keeps the ride on the phone
// (ACTIVE_RIDE_KEY); the pill above the nav reads the same ride, says the one thing to know next
// with its clock time and minutes, and opens the trip. Angular-free so every rule here is unit-tested;
// OngoingTripService and the pill only wire it to storage and the network.

import { formatClockTime } from '../arrival-time';
import { ActiveRide, Trip, routeLabel } from './trip';

/** Once the rider has got to the end of the trip, it ends by itself this long after. */
export const AUTO_END_AFTER_MS = 10 * 60_000;

/** How long Undo stays on the pill after the rider ends a trip from it. */
export const UNDO_MS = 6_000;

/** Where the rider is on the trip, as the pill tells it. */
export type OngoingStage = 'waiting' | 'riding' | 'between' | 'arrived';

export function ongoingStage(ride: ActiveRide, legCount: number): OngoingStage {
  if (ride.alightedAt !== undefined) {
    return ride.legIndex >= legCount - 1 ? 'arrived' : 'between';
  }
  return ride.waiting ? 'waiting' : 'riding';
}

/** The rider got to the end long enough ago that the trip is over. */
export function tripIsOver(ride: ActiveRide, legCount: number, now: number): boolean {
  return ongoingStage(ride, legCount) === 'arrived' && now - (ride.alightedAt ?? now) >= AUTO_END_AFTER_MS;
}

/** When a trip that got to its end ends by itself; null while it is still going. */
export function autoEndAt(ride: ActiveRide, legCount: number): number | null {
  return ongoingStage(ride, legCount) === 'arrived' ? (ride.alightedAt ?? 0) + AUTO_END_AFTER_MS : null;
}

/**
 * The ride under way and its trip, or null when there is none, its trip has been deleted, or it got
 * to its end more than AUTO_END_AFTER_MS ago.
 */
export function ongoingTrip(ride: ActiveRide | null, trips: readonly Trip[], now: number): { ride: ActiveRide; trip: Trip } | null {
  if (!ride) {
    return null;
  }
  const trip = trips.find(t => t.id === ride.tripId);
  if (!trip || ride.legIndex >= trip.legs.length || tripIsOver(ride, trip.legs.length, now)) {
    return null;
  }
  return { ride, trip };
}

/**
 * What the pill asks CTA, one request every refresh: the vehicle ridden, followed by id; the stop of
 * the vehicle waited for (its arrivals say when it comes and that it has gone by, as on the trip
 * screen); the next ride's stops while walking to it; nothing once the trip has got to its end.
 */
export type OngoingAsk = { kind: 'follow'; legIndex: number } | { kind: 'stops'; legIndex: number } | null;

export function ongoingAsk(ride: ActiveRide, legCount: number): OngoingAsk {
  switch (ongoingStage(ride, legCount)) {
    case 'riding':
      return { kind: 'follow', legIndex: ride.legIndex };
    case 'waiting':
      return { kind: 'stops', legIndex: ride.legIndex };
    case 'between':
      return { kind: 'stops', legIndex: ride.legIndex + 1 };
    default:
      return null;
  }
}

/** The pill's words: what is happening, and the time that matters next. */
export interface OngoingGlance {
  /** "On the Blue Line to Monroe". */
  text: string;
  /** "Arrive 7:31 PM, 12 min"; empty when not known. */
  time: string;
  /** The colour of the ride the rider is on, waiting for or walking to: a leg index. */
  legIndex: number;
}

/**
 * Minutes from now, rounded as the arrivals countdowns round them (countdownLabel), so the pill and
 * the screens agree: "12 min", or "now" at a minute or less, where a countdown says DUE.
 */
export function minutesWords(epochMs: number, now: number): string {
  const minutes = Math.round((epochMs - now) / 60_000);
  return minutes > 1 ? `${minutes} min` : 'now';
}

function timeWords(word: string, epochMs: number | null | undefined, now: number): string {
  if (epochMs === null || epochMs === undefined || !Number.isFinite(epochMs)) {
    return '';
  }
  return `${word} ${formatClockTime(epochMs)}, ${minutesWords(epochMs, now)}`;
}

/**
 * What the live answer says, for the stage the rider is at: when the vehicle waited for reaches the
 * stop, when the ridden one gets to where the rider gets off, or when the next ride leaves.
 */
export interface OngoingLive {
  boardEpochMs?: number | null;
  alightEpochMs?: number | null;
  nextBoardEpochMs?: number | null;
}

export function ongoingGlance(trip: Trip, ride: ActiveRide, live: OngoingLive, now: number): OngoingGlance {
  const legs = trip.legs;
  const leg = legs[ride.legIndex];
  const label = routeLabel(leg);
  const last = ride.legIndex >= legs.length - 1;
  switch (ongoingStage(ride, legs.length)) {
    case 'waiting':
      return {
        text: `Waiting for the ${label} at ${leg.boardName}`,
        time: timeWords('Comes', live.boardEpochMs ?? ride.boardAt, now),
        legIndex: ride.legIndex
      };
    case 'riding':
      return {
        text: `On the ${label} to ${leg.alightName}`,
        time: timeWords(last ? 'Arrive' : 'Off', live.alightEpochMs, now),
        legIndex: ride.legIndex
      };
    case 'between': {
      const next = legs[ride.legIndex + 1];
      return {
        text: `Walk to ${next.boardName} for the ${routeLabel(next)}`,
        time: timeWords('Leaves', live.nextBoardEpochMs, now),
        legIndex: ride.legIndex + 1
      };
    }
    default:
      return {
        text: `Arrived at ${leg.alightName}`,
        time: Number.isFinite(ride.alightedAt) ? formatClockTime(ride.alightedAt!) : '',
        legIndex: ride.legIndex
      };
  }
}
