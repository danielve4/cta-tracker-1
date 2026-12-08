// The trip drawn as one line: for each leg, the vehicle it is planned on, when it leaves and gets
// in, the connection onto it, and where the rider is. The trip screen draws this; the wording stays
// in trip.ts. Angular-free and unit-tested.

import {
  ActiveRide, Confidence, Connection, LIKELY_MARGIN_MIN, LegOption, OptionStatus, RideProgress, pickConnection,
  waitingOption
} from './trip';

export type LegState = 'upcoming' | 'riding' | 'done';

export interface TimelineLeg {
  state: LegState;
  /** The vehicle this leg is planned on, picked or being ridden; null when none can be made yet. */
  vehicleId: string | null;
  /** When it leaves the boarding stop; NaN when not known (already on it, or nothing listed). */
  boardEpochMs: number;
  /** When it gets in; NaN when not known. */
  alightEpochMs: number;
  status: OptionStatus;
  scheduled: boolean;
  /** Where it is headed, as CTA words it; empty when not known. */
  headsign: string;
  /** The connection onto this leg: how much time there is at the stop. Upcoming legs after the first only. */
  connection: { marginMinutes: number; confidence: Confidence } | null;
  /** How far along the ride is, 0 to 1, while riding. */
  progress: number | null;
  stopsLeft: number | null;
  /** The rider can say they are on one of this leg's vehicles now. */
  boardable: boolean;
  /** Planned on a ride from CTA's timetable, as nothing live that can be made is listed yet. */
  fromTimetable: boolean;
}

/** Where the rider is on the line. */
export type YouAre =
  | { at: 'stop'; leg: number }
  | { at: 'ride'; leg: number }
  | { at: 'walk'; leg: number }
  | { at: 'end' };

export interface Timeline {
  legs: TimelineLeg[];
  /** When the rider gets to the end, or NaN when that cannot be timed yet. */
  arrivalEpochMs: number;
  you: YouAre;
}

/** The marker never sits right on a stop while riding, so it reads as between them. */
const PROGRESS_MIN = 0.08;
const PROGRESS_MAX = 0.92;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** How far along a ride is, by time: from when the rider said they were on it to when they get off. */
export function rideFraction(startedAt: number, alightEpochMs: number, now: number): number {
  if (!Number.isFinite(alightEpochMs) || alightEpochMs <= startedAt) {
    return PROGRESS_MIN;
  }
  return clamp((now - startedAt) / (alightEpochMs - startedAt), PROGRESS_MIN, PROGRESS_MAX);
}

function emptyLeg(state: LegState): TimelineLeg {
  return {
    state, vehicleId: null, boardEpochMs: NaN, alightEpochMs: NaN, status: '', scheduled: false,
    headsign: '', connection: null, progress: null, stopsLeft: null, boardable: false, fromTimetable: false
  };
}

function fromOption(leg: TimelineLeg, option: LegOption): TimelineLeg {
  return {
    ...leg,
    vehicleId: option.vehicleId,
    boardEpochMs: option.boardEpochMs,
    alightEpochMs: option.alightEpochMs,
    status: option.status,
    scheduled: option.scheduled,
    headsign: option.headsign,
    fromTimetable: !!option.timetable
  };
}

/** The vehicle the rider tapped, with whatever time they have for it, even if it looks too tight. */
function tappedConnection(readyAt: number, option: LegOption): Connection {
  const margin = Number.isFinite(readyAt) ? (option.boardEpochMs - readyAt) / 60_000 : 0;
  return {
    option,
    marginMinutes: Math.max(0, Math.floor(margin)),
    confidence: margin >= LIKELY_MARGIN_MIN && !option.scheduled ? 'likely' : 'tight'
  };
}

/**
 * The whole trip as it stands. Before the rider boards, the first leg is planned on `chosen` (the
 * vehicle they tapped) or else the soonest one listed. After that, every leg waits for the first
 * vehicle the rider can make, except the next one to board, which follows `chosen` too.
 */
export function tripTimeline(
  legCount: number,
  legOptions: readonly (readonly LegOption[])[],
  walks: readonly number[],
  ride: ActiveRide | null,
  progress: RideProgress | null,
  now: number,
  chosen: string | null = null
): Timeline {
  const legs: TimelineLeg[] = [];
  const walkMs = (leg: number) => leg < legCount - 1 ? (walks[leg] ?? 0) * 60_000 : 0;
  /** When the rider is at the next leg's stop, ready to board. */
  let readyAt = NaN;
  let start: number;
  let you: YouAre = { at: 'stop', leg: 0 };

  if (!ride || ride.legIndex >= legCount) {
    const options = [...(legOptions[0] ?? [])].sort((a, b) => a.boardEpochMs - b.boardEpochMs);
    const option = options.find(o => o.vehicleId === chosen) ?? options[0];
    legs.push({ ...(option ? fromOption(emptyLeg('upcoming'), option) : emptyLeg('upcoming')), boardable: true });
    readyAt = option ? option.alightEpochMs + walkMs(0) : NaN;
    start = 1;
  } else if (ride.waiting && ride.alightedAt === undefined) {
    // Picked but not there yet: the rider is still at the stop, and the leg is planned on that vehicle.
    const r = ride.legIndex;
    for (let i = 0; i < r; i++) {
      legs.push(emptyLeg('done'));
    }
    const option = waitingOption(ride, legOptions[r] ?? []);
    legs.push({ ...fromOption(emptyLeg('upcoming'), option), boardable: true });
    you = { at: 'stop', leg: r };
    readyAt = option.alightEpochMs + walkMs(r);
    start = r + 1;
  } else {
    const r = ride.legIndex;
    for (let i = 0; i < r; i++) {
      legs.push(emptyLeg('done'));
    }
    if (ride.alightedAt !== undefined) {
      legs.push({ ...emptyLeg('done'), vehicleId: ride.vehicleId, alightEpochMs: ride.alightedAt });
      if (r === legCount - 1) {
        return { legs, arrivalEpochMs: ride.alightedAt, you: { at: 'end' } };
      }
      you = { at: 'walk', leg: r };
      // Once the walk is behind them, the rider is ready now, not in the past.
      readyAt = Math.max(now, ride.alightedAt + walkMs(r));
    } else {
      const alight = progress?.alightEpochMs ?? NaN;
      legs.push({
        ...emptyLeg('riding'),
        vehicleId: ride.vehicleId,
        alightEpochMs: alight,
        progress: rideFraction(ride.startedAt, alight, now),
        stopsLeft: progress?.stopsLeft ?? null
      });
      you = { at: 'ride', leg: r };
      readyAt = alight + walkMs(r);
    }
    start = r + 1;
  }

  for (let k = start; k < legCount; k++) {
    const boardable = !!ride && ride.alightedAt !== undefined && k === ride.legIndex + 1;
    const tapped = boardable ? (legOptions[k] ?? []).find(o => o.vehicleId === chosen) : undefined;
    const connection = tapped ? tappedConnection(readyAt, tapped) : pickConnection(readyAt, legOptions[k] ?? []);
    if (!connection) {
      legs.push({ ...emptyLeg('upcoming'), boardable });
      readyAt = NaN;
      continue;
    }
    legs.push({
      ...fromOption(emptyLeg('upcoming'), connection.option),
      connection: { marginMinutes: connection.marginMinutes, confidence: connection.confidence },
      boardable
    });
    readyAt = connection.option.alightEpochMs + walkMs(k);
  }

  const last = legs[legCount - 1];
  return { legs, arrivalEpochMs: last ? last.alightEpochMs : NaN, you };
}

// ── What picking a later vehicle costs ──

export interface ChoiceCost {
  /** When the vehicle the rider picked leaves, and when the soonest one does. */
  pickedBoardMs: number;
  soonestBoardMs: number;
  /** How much later (positive) or sooner (negative) the trip ends on the picked vehicle, in whole minutes. */
  laterByMin: number;
}

/**
 * What the rider's pick does to the arrival, against taking the soonest vehicle on the same leg:
 * `soonest` is the timeline with nothing picked, `picked` the one drawn. Null when nothing later was
 * picked, or either arrival cannot be timed yet. A later first vehicle can still make the same
 * connection, so the answer can be zero.
 */
export function choiceCost(soonest: Timeline, picked: Timeline): ChoiceCost | null {
  const k = picked.legs.findIndex(leg => leg.boardable && leg.state === 'upcoming');
  const mine = picked.legs[k];
  const first = soonest.legs[k];
  if (k < 0 || !first || !mine.vehicleId || mine.vehicleId === first.vehicleId) {
    return null;
  }
  if (![picked.arrivalEpochMs, soonest.arrivalEpochMs, mine.boardEpochMs, first.boardEpochMs].every(Number.isFinite)) {
    return null;
  }
  return {
    pickedBoardMs: mine.boardEpochMs,
    soonestBoardMs: first.boardEpochMs,
    laterByMin: Math.round((picked.arrivalEpochMs - soonest.arrivalEpochMs) / 60_000)
  };
}
