/**
 * A trip read against CTA's timetable: when the last ride of each leg leaves tonight, and a whole
 * trip planned for a later time, legs chained with their walks. Angular-free and unit-tested.
 */
import { formatClockTime } from '../arrival-time';
import { SERVICE_GAP_MS, TimetableResponse, TimetableRide, TimetableRouteAnswer, clockWithDay } from '../timetable';
import { LegOption, MIN_TRANSFER_MARGIN_MIN, TripLeg, routeLabel } from './trip';

/** A leg's last ride is worth a line once it leaves within this long. */
export const LAST_RIDE_SOON_MS = 2 * 60 * 60_000;

/** The first route the timetable knows in an answer. */
export function knownRoute(response: TimetableResponse | undefined): TimetableRouteAnswer | undefined {
  return response?.routes?.find(route => route.known);
}

export interface ServiceEnd {
  /** The last ride before service stops for the night; null when it runs all night or none is known. */
  last: number | null;
  /** The first ride once it starts again. */
  first: number | null;
  /** Service has already stopped for now: nothing leaves until `first`. */
  over: boolean;
}

/**
 * When a leg's service stops, from a `kind=ride&after=` answer asked from `startMs`. The function's
 * `last` is the ride before the first long break it finds after `startMs`, so asked inside that
 * break it finds tomorrow night's; a first ride that far off means the break is now.
 */
export function serviceEnd(answer: TimetableRouteAnswer | undefined, startMs: number): ServiceEnd | null {
  if (!answer?.known) {
    return null;
  }
  const next = answer.rides?.find((ride): ride is TimetableRide => !!ride && Number.isFinite(ride.board));
  if (next && next.board - startMs >= SERVICE_GAP_MS) {
    return { last: null, first: next.board, over: true };
  }
  return { last: answer.last ?? null, first: answer.first ?? null, over: false };
}

/**
 * The leg's line about its last ride, when it matters now: "Last Blue Line from O'Hare that gets to
 * Clark/Lake leaves 12:38 AM." within two hours of it, or, once service has stopped, when the first
 * one leaves. Null otherwise.
 */
export function lastRideSentence(
  leg: Pick<TripLeg, 'mode' | 'route' | 'boardName' | 'alightName'>, end: ServiceEnd | null, nowMs: number
): string | null {
  if (!end) {
    return null;
  }
  const label = routeLabel(leg);
  if (end.over && end.first !== null) {
    return `No ${label} from ${leg.boardName} to ${leg.alightName} until ${clockWithDay(end.first, nowMs)}, by CTA's timetable.`;
  }
  if (end.last !== null && end.last >= nowMs - 60_000 && end.last - nowMs <= LAST_RIDE_SOON_MS) {
    return `Last ${label} from ${leg.boardName} that gets to ${leg.alightName} leaves ${clockWithDay(end.last, nowMs)}, by CTA's timetable.`;
  }
  return null;
}

/** One leg of a trip planned from the timetable. */
export interface AheadLeg {
  leg: TripLeg;
  board: number;
  alight: number;
  head: string;
}

export interface AheadPlan {
  legs: AheadLeg[];
  /** When the rider gets to the end; NaN when a leg has no ride the timetable lists. */
  arrival: number;
  /** The first leg with no ride to make, when there is one. */
  stuck: number | null;
}

/**
 * A trip planned for later from the timetable: leave at `startMs`, take the first scheduled ride of
 * each leg the rider can make (a minute's margin after the walk, as for live connections), get off,
 * walk, and so on. `rides[i]` are leg `i`'s rides from a `kind=ride&after=` answer.
 */
export function planAhead(
  legs: readonly TripLeg[], walks: readonly number[], rides: readonly (readonly (TimetableRide | null)[])[], startMs: number
): AheadPlan {
  const planned: AheadLeg[] = [];
  let ready = startMs;
  for (let i = 0; i < legs.length; i++) {
    const earliest = i === 0 ? ready : ready + MIN_TRANSFER_MARGIN_MIN * 60_000;
    const ride = (rides[i] ?? [])
      .filter((r): r is TimetableRide => !!r && Number.isFinite(r.board) && Number.isFinite(r.alight))
      .sort((a, b) => a.board - b.board)
      .find(r => r.board >= earliest);
    if (!ride) {
      return { legs: planned, arrival: NaN, stuck: i };
    }
    planned.push({ leg: legs[i], board: ride.board, alight: ride.alight, head: ride.head });
    ready = ride.alight + (i < legs.length - 1 ? (walks[i] ?? 0) * 60_000 : 0);
  }
  return { legs: planned, arrival: ready, stuck: null };
}

/**
 * The sentences a planned trip reads as, one per leg and one for the arrival:
 * "Brown Line from Southport at 7:41 AM, off at Jackson 8:02 AM." "Walk 4 min." "Arrive 8:20 AM."
 */
export function aheadSentences(plan: AheadPlan, walks: readonly number[], nowMs: number): string[] {
  const lines: string[] = [];
  plan.legs.forEach((p, i) => {
    const toward = p.head ? ` toward ${p.head}` : '';
    lines.push(`${routeLabel(p.leg)}${toward} from ${p.leg.boardName} at ${clockWithDay(p.board, nowMs)}, `
      + `off at ${p.leg.alightName} ${formatClockTime(p.alight)}.`);
    if (i < plan.legs.length - 1 || (plan.stuck !== null && i === plan.legs.length - 1)) {
      const walk = walks[i] ?? 0;
      lines.push(walk > 0 ? `Walk ${walk} min.` : 'Then straight over.');
    }
  });
  if (plan.stuck !== null) {
    const leg = plan.legs.length < 1 ? null : plan.legs[plan.legs.length - 1].leg;
    lines.push(leg === null && plan.stuck === 0
      ? 'CTA\'s timetable lists nothing for this trip around then.'
      : 'CTA\'s timetable lists no connection you can make after that.');
  } else if (Number.isFinite(plan.arrival)) {
    lines.push(`Arrive ${clockWithDay(plan.arrival, nowMs)}.`);
  }
  return lines;
}

/**
 * The moment a picked clock time ("07:30", from a time input) means: today if it is still to come,
 * else tomorrow. NaN for anything unreadable.
 */
export function pickedMoment(hhmm: string, nowMs: number): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!match) {
    return NaN;
  }
  const at = new Date(nowMs);
  at.setHours(Number(match[1]), Number(match[2]), 0, 0);
  let ms = at.getTime();
  if (ms < nowMs - 60_000) {
    at.setDate(at.getDate() + 1);
    ms = at.getTime();
  }
  return ms;
}

// ── Rides from the timetable when nothing live can be made ──

/**
 * A scheduled ride this soon after the last vehicle CTA lists is most likely that same vehicle,
 * running a little off its time, so only rides past it count as ones CTA has not listed yet.
 */
export const AFTER_LIVE_MS = 3 * 60_000;

/**
 * A leg's vehicles with CTA's timetable added past what CTA tracks: each scheduled ride that leaves
 * after now and after the last live vehicle, marked as from the timetable. The live ones come first
 * whenever the rider can make one, since a connection takes the first vehicle that can be made.
 */
export function withTimetable(
  live: readonly LegOption[], rides: readonly TimetableRide[], nowMs: number
): LegOption[] {
  const lastLive = live.reduce((latest, option) =>
    Number.isFinite(option.boardEpochMs) ? Math.max(latest, option.boardEpochMs) : latest, -Infinity);
  const from = Math.max(nowMs, lastLive + AFTER_LIVE_MS);
  const scheduled = rides
    .filter(ride => Number.isFinite(ride.board) && Number.isFinite(ride.alight) && ride.alight > ride.board && ride.board > from)
    .sort((a, b) => a.board - b.board)
    .map((ride): LegOption => ({
      vehicleId: `timetable-${ride.id}-${ride.board}`,
      boardEpochMs: ride.board,
      alightEpochMs: ride.alight,
      status: 'scheduled',
      headsign: ride.head,
      scheduled: true,
      timetable: true
    }));
  return [...live, ...scheduled];
}

/** Where the timetable is asked from for a leg: past the last live vehicle, rounded down to `stepMs`. */
export function timetableFrom(live: readonly LegOption[], nowMs: number, stepMs: number): number {
  const lastLive = live.reduce((latest, option) =>
    Number.isFinite(option.boardEpochMs) ? Math.max(latest, option.boardEpochMs) : latest, nowMs);
  return Math.floor(lastLive / stepMs) * stepMs;
}
