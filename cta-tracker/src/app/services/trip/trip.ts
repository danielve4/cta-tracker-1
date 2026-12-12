// Trips: a saved ride of one or two legs (bus or train), with a walk between them. The trip screen
// follows the vehicle the rider says they are on, works out the connection they will likely catch
// and when they get to the end. Angular-free so every rule here is unit-tested; TripService and the
// two trip screens only wire it to storage and the network.
//
// Nothing here is written for a route: walks come from the two stops' coordinates, connections from
// the live predictions at the stop, and the arrival from the vehicle's own predictions.

import type { Favorite } from '../Favorite';
import { formatClockTime } from '../arrival-time';
import { TRAIN_ROUTE_ID_TO_LINE_NAME } from '../../trainResponse';

export type TripMode = 'bus' | 'train';

export interface TripLeg {
  mode: TripMode;
  /** A bus route (`22`) or a train line's route id (`Blue`). */
  route: string;
  /** A bus direction as Bus Tracker names it (`Northbound`); empty for a train, whose direction is wherever the alight station is. */
  direction: string;
  /** Where the rider gets on: a bus stop's stpid or a station's mapid. */
  boardId: string;
  boardName: string;
  /** Where the rider gets off, the same kind of id. */
  alightId: string;
  alightName: string;
}

/**
 * Kept in the same `favorites` list as the stops, so it survives Clear Cache and rides along with
 * favorites sync with no change on the server. `type: 'trip'` is what tells the two apart.
 */
export interface Trip {
  type: 'trip';
  id: string;
  name: string;
  legs: TripLeg[];
  /** The rider's own walk for each transfer, in minutes; a missing entry means the worked-out one. */
  walkMinutes?: (number | null)[];
  /** Straight-line feet between where leg i ends and leg i + 1 starts, measured when the trip was saved. */
  transferFeet?: (number | null)[];
}

/** Phase one: a ride and one connection. */
export const MAX_TRIP_LEGS = 3;

/** The ride under way, kept on the phone so a reload (iOS discards a backgrounded app) keeps it. */
export const ACTIVE_RIDE_KEY = 'trip-active-ride';

// ── Storage ──

function isLeg(value: unknown): value is TripLeg {
  const leg = value as TripLeg;
  return !!leg && (leg.mode === 'bus' || leg.mode === 'train')
    && typeof leg.route === 'string' && !!leg.route
    && typeof leg.boardId === 'string' && !!leg.boardId
    && typeof leg.alightId === 'string' && !!leg.alightId;
}

export function isTrip(value: unknown): value is Trip {
  const trip = value as Trip;
  return !!trip && trip.type === 'trip' && typeof trip.id === 'string' && !!trip.id
    && Array.isArray(trip.legs) && trip.legs.length > 0 && trip.legs.every(isLeg);
}

/**
 * The saved list holds stops and trips side by side. Everything that reads favorites as stops gets
 * the stops alone; anything with `type: 'trip'` that does not read as a whole trip is dropped from
 * both, so a damaged entry never shows up as a stop with no route.
 */
export function splitFavorites(raw: unknown): { stops: Favorite[]; trips: Trip[] } {
  const stops: Favorite[] = [];
  const trips: Trip[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    if ((entry as { type?: string })?.type === 'trip') {
      if (isTrip(entry)) {
        trips.push(entry);
      }
    } else if (entry && typeof entry === 'object') {
      stops.push(entry as Favorite);
    }
  }
  return { stops, trips };
}

export function newTripId(now: number, random: number): string {
  return `t${now.toString(36)}${Math.floor(random * 1e6).toString(36)}`;
}

/** The trip's default name: where it starts and where it ends. */
export function defaultTripName(legs: readonly TripLeg[]): string {
  if (!legs.length) {
    return 'Trip';
  }
  return `${legs[0].boardName} to ${legs[legs.length - 1].alightName}`;
}

/** `#22 bus`, `Blue Line`. */
export function routeLabel(leg: Pick<TripLeg, 'mode' | 'route'>): string {
  return leg.mode === 'bus' ? `#${leg.route} bus` : TRAIN_ROUTE_ID_TO_LINE_NAME[leg.route] ?? `${leg.route} Line`;
}

/** What a trip rides, for its row in Favorites: "#22 bus, then Brown Line". */
export function tripRoutes(trip: Pick<Trip, 'legs'>): string {
  return trip.legs.map(routeLabel).join(', then ');
}

// ── Walking ──

/** About 3 mph, an ordinary walk. */
export const WALK_FEET_PER_MINUTE = 264;
/** Streets are not straight lines: the straight-line distance is padded by this much. */
export const STREET_FACTOR = 1.3;
/** Getting through the fare gates and up or down to a platform. */
export const PLATFORM_MINUTES = 1;
/** When the two stops' coordinates are not known. */
export const UNKNOWN_WALK_MINUTES = 3;
/** The stepper's range on the trip screen. */
export const MAX_WALK_MINUTES = 30;

/** Minutes to walk a straight-line distance to a stop or station; at least one. */
export function walkMinutesFor(feet: number, boardMode: TripMode): number {
  if (!Number.isFinite(feet) || feet < 0) {
    return UNKNOWN_WALK_MINUTES;
  }
  const walk = Math.ceil((feet * STREET_FACTOR) / WALK_FEET_PER_MINUTE);
  return Math.max(1, walk + (boardMode === 'train' ? PLATFORM_MINUTES : 0));
}

/** The walk before leg `index + 1`: the rider's own number if they set one, else the worked-out one. */
export function transferWalk(trip: Pick<Trip, 'walkMinutes'>, index: number, workedOut: number): number {
  const own = trip.walkMinutes?.[index];
  return typeof own === 'number' && Number.isFinite(own) ? clampWalk(own) : workedOut;
}

/** Whether the rider has set transfer `index`'s walk themselves. */
export function ownWalk(trip: Pick<Trip, 'walkMinutes'>, index: number): boolean {
  const own = trip.walkMinutes?.[index];
  return typeof own === 'number' && Number.isFinite(own);
}

/** Every transfer's walk, in minutes, in order. */
export function tripWalks(trip: Trip): number[] {
  return trip.legs.slice(1).map((next, index) =>
    transferWalk(trip, index, walkMinutesFor(trip.transferFeet?.[index] ?? NaN, next.mode)));
}

export function clampWalk(minutes: number): number {
  return Math.min(MAX_WALK_MINUTES, Math.max(0, Math.round(minutes)));
}

/** The trip with transfer `index`'s walk set; the list grows as needed. */
export function withWalk(trip: Trip, index: number, minutes: number | null): Trip {
  const walks = [...(trip.walkMinutes ?? [])];
  while (walks.length <= index) {
    walks.push(null);
  }
  walks[index] = minutes === null ? null : clampWalk(minutes);
  return { ...trip, walkMinutes: walks };
}

// ── The vehicles a leg can be ridden on ──

export type OptionStatus = 'due' | 'delayed' | 'scheduled' | '';

/** One vehicle that stops where the leg starts and gets to where it ends. */
export interface LegOption {
  /** A bus's vid or a train's run number. */
  vehicleId: string;
  /** When it gets to the boarding stop, on this device's clock. */
  boardEpochMs: number;
  /** When it gets to where the rider gets off; NaN for a bus listed only at the boarding stop so far. */
  alightEpochMs: number;
  status: OptionStatus;
  /** Where it is headed, as CTA words it. */
  headsign: string;
  /** Running from the timetable rather than tracked (a scheduled or faulted train). */
  scheduled: boolean;
  /** Its time off is CTA's timetable ride time added to its live time here, as CTA has not timed it there yet. */
  estimated?: boolean;
  /** Not tracked at all: a ride from CTA's timetable, shown until CTA lists a live one that can be made. */
  timetable?: boolean;
}

// ── Connections ──

/** Less time than this between getting to the stop and the vehicle leaving, and it is not counted. */
export const MIN_TRANSFER_MARGIN_MIN = 1;
/** This much to spare or more reads as likely; less reads as tight. */
export const LIKELY_MARGIN_MIN = 3;

export type Confidence = 'likely' | 'tight';

export interface Connection {
  option: LegOption;
  /** Whole minutes to spare at the stop. */
  marginMinutes: number;
  confidence: Confidence;
}

/**
 * The first vehicle the rider can make from `readyAtMs` (when they get to the stop): it must leave
 * at least a minute after they get there. A train running from the timetable is never more than
 * tight, since it may not be where the timetable says.
 */
export function pickConnection(readyAtMs: number, options: readonly LegOption[]): Connection | null {
  if (!Number.isFinite(readyAtMs)) {
    return null;
  }
  const sorted = options
    .filter(option => Number.isFinite(option.boardEpochMs))
    .sort((a, b) => a.boardEpochMs - b.boardEpochMs);
  for (const option of sorted) {
    const margin = (option.boardEpochMs - readyAtMs) / 60_000;
    if (margin >= MIN_TRANSFER_MARGIN_MIN) {
      const marginMinutes = Math.floor(margin);
      const confidence: Confidence = margin >= LIKELY_MARGIN_MIN && !option.scheduled ? 'likely' : 'tight';
      return { option, marginMinutes, confidence };
    }
  }
  return null;
}

/** What happens on each leg from `startLeg` on, given when the rider is ready for it. */
export interface TripPlan {
  /** One entry per leg from `startLeg`; null where nothing listed can be made. */
  connections: (Connection | null)[];
  /** When the rider gets to the end, or NaN when a leg has no connection listed yet. */
  arrivalEpochMs: number;
  /** When the rider gets to the stop of the first leg that has nothing listed, for the wording. */
  stuckReadyAtMs?: number;
  stuckLeg?: number;
}

/**
 * Chains the legs: the rider is ready at `readyAtMs` for leg `startLeg`, takes the first vehicle
 * they can make, gets off, walks `walks[i]` minutes to the next leg's stop, and so on.
 */
export function planFrom(
  startLeg: number,
  readyAtMs: number,
  legOptions: readonly (readonly LegOption[])[],
  walks: readonly number[]
): TripPlan {
  const connections: (Connection | null)[] = [];
  let readyAt = readyAtMs;
  for (let leg = startLeg; leg < legOptions.length; leg++) {
    const connection = pickConnection(readyAt, legOptions[leg]);
    connections.push(connection);
    if (!connection) {
      // Later legs cannot be timed without this one.
      for (let rest = leg + 1; rest < legOptions.length; rest++) {
        connections.push(null);
      }
      return { connections, arrivalEpochMs: NaN, stuckReadyAtMs: readyAt, stuckLeg: leg };
    }
    readyAt = connection.option.alightEpochMs + (leg < legOptions.length - 1 ? (walks[leg] ?? 0) * 60_000 : 0);
  }
  return { connections, arrivalEpochMs: readyAt };
}

/**
 * For each vehicle the rider could take on the first leg: the rest of the trip if they take it.
 * The connection is picked from when that vehicle gets them off plus the walk.
 */
export function plansForFirstLeg(
  legOptions: readonly (readonly LegOption[])[],
  walks: readonly number[],
  limit = 4
): { option: LegOption; rest: TripPlan }[] {
  const first = [...(legOptions[0] ?? [])].sort((a, b) => a.boardEpochMs - b.boardEpochMs).slice(0, limit);
  return first.map(option => {
    if (legOptions.length === 1) {
      return { option, rest: { connections: [], arrivalEpochMs: option.alightEpochMs } };
    }
    const ready = option.alightEpochMs + (walks[0] ?? 0) * 60_000;
    return { option, rest: planFrom(1, ready, legOptions, walks) };
  });
}

// ── The ride the rider is on ──

/** Saved on the phone while a trip is under way, so a reload (iOS discards a backgrounded app) keeps it. */
export interface ActiveRide {
  tripId: string;
  legIndex: number;
  vehicleId: string;
  startedAt: number;
  /** Set once the vehicle has reached where the rider gets off: when it got there. */
  alightedAt?: number;
  /**
   * The rider has picked this vehicle but it has not reached their stop yet: they are still waiting
   * for it. It turns into the ride once CTA stops listing it at the boarding stop and its time there
   * has come, or when the rider says they are on it.
   */
  waiting?: boolean;
  /** While waiting: when the vehicle was last due at the boarding stop. */
  boardAt?: number;
}

/** A vehicle due this soon (or marked due) is at the stop: the rider can be on it now. */
export const BOARD_NOW_MS = 60_000;

/** Whether picking this vehicle means the rider is on it now, or will wait for it. */
export function boardsNow(option: Pick<LegOption, 'boardEpochMs' | 'status'>, now: number): boolean {
  return option.status === 'due' || !Number.isFinite(option.boardEpochMs) || option.boardEpochMs - now <= BOARD_NOW_MS;
}

/**
 * While waiting for a vehicle: whether it has left the boarding stop with the rider on it. CTA stops
 * listing a vehicle at a stop once it has gone by, so it has when it is no longer listed there and
 * its last known time there has come (a minute's slack for a prediction that drops off early).
 */
export function waitIsOver(listedAtBoard: boolean, lastBoardAt: number | undefined, now: number): boolean {
  if (listedAtBoard) {
    return false;
  }
  return lastBoardAt === undefined || !Number.isFinite(lastBoardAt) || now >= lastBoardAt - BOARD_NOW_MS;
}

/**
 * A listing this much later than the vehicle's last known time at the stop is a later trip of the same
 * run, not the one the rider is waiting for: a Brown Line run passes Southport for the Loop, goes on
 * to Kimball and is listed at Southport again about 50 minutes later, and a bus does the same on its
 * next trip in that direction. Between two refreshes a prediction never slips this far.
 */
export const NEW_PASS_GAP_MS = 20 * 60_000;

/** Whether a time listed at the boarding stop is the same pass as the one last known. */
export function samePass(listedAt: number, lastBoardAt: number | undefined): boolean {
  return lastBoardAt === undefined || !Number.isFinite(lastBoardAt) || !Number.isFinite(listedAt)
    || listedAt - lastBoardAt <= NEW_PASS_GAP_MS;
}

/** The vehicle the rider is waiting for, from what is listed, or as last known when it is not. */
export function waitingOption(ride: ActiveRide, options: readonly LegOption[]): LegOption {
  return options.find(o => o.vehicleId === ride.vehicleId && samePass(o.boardEpochMs, ride.boardAt)) ?? {
    vehicleId: ride.vehicleId, boardEpochMs: ride.boardAt ?? NaN, alightEpochMs: NaN,
    status: '', headsign: '', scheduled: false
  };
}

/**
 * A ride the rider has marked as begun, though the vehicle is further off than this from the boarding
 * stop, is not under way: following it shows the stop still ahead. Wider than BOARD_NOW_MS so a
 * prediction a refresh behind never undoes a ride that has just begun.
 */
export const NOT_AT_STOP_MS = 2 * 60_000;

/**
 * When following the ridden vehicle shows it still to reach the boarding stop, the time it is due
 * there, so the ride goes back to waiting for it; null when it is there or past it.
 */
export function stillToBoard(progress: RideProgress | null, now: number): number | null {
  const at = progress?.boardEpochMs;
  return at !== undefined && Number.isFinite(at) && at - now > NOT_AT_STOP_MS ? at : null;
}

/** A ride older than this is over, whatever it says. */
export const RIDE_EXPIRY_MS = 3 * 60 * 60 * 1000;

/** The ride kept on the phone, whichever trip it is for; null when there is none or it has expired. */
export function parseActiveRide(raw: string | null, now: number): ActiveRide | null {
  if (!raw) {
    return null;
  }
  try {
    const ride = JSON.parse(raw) as ActiveRide;
    if (!ride || typeof ride.tripId !== 'string' || !ride.tripId || typeof ride.vehicleId !== 'string' || !ride.vehicleId
      || !Number.isInteger(ride.legIndex) || ride.legIndex < 0
      || !Number.isFinite(ride.startedAt) || now - ride.startedAt > RIDE_EXPIRY_MS || ride.startedAt > now + 60_000) {
      return null;
    }
    return ride;
  } catch {
    return null;
  }
}

export function readActiveRide(raw: string | null, tripId: string, now: number): ActiveRide | null {
  const ride = parseActiveRide(raw, now);
  return ride?.tripId === tripId ? ride : null;
}

/** How far along the ridden vehicle is, from following it. */
export interface RideProgress {
  /** Stops still to come, counting the one where the rider gets off; null when only the time is known. */
  stopsLeft: number | null;
  alightEpochMs: number;
  /** The stop the vehicle is heading to next, when following it says. */
  nextStop?: string;
  /**
   * Set when following the vehicle shows it has yet to reach the boarding stop: when it is due there.
   * stopsLeft then counts from the boarding stop.
   */
  boardEpochMs?: number;
}

// ── Wording ──

export function stopsWord(count: number): string {
  return count === 1 ? '1 stop' : `${count} stops`;
}

export function confidenceWord(confidence: Confidence): string {
  return confidence === 'likely' ? 'likely' : 'tight';
}

/** `Catch the 9:14 PM Blue Line, likely, 4 min to spare.` */
export function connectionSentence(leg: TripLeg, connection: Connection): string {
  const spare = connection.marginMinutes === 1 ? '1 min to spare' : `${connection.marginMinutes} min to spare`;
  return `Catch the ${formatClockTime(connection.option.boardEpochMs)} ${routeLabel(leg)} at ${leg.boardName}, ${confidenceWord(connection.confidence)}, ${spare}.`;
}

/**
 * `No Blue Line at Clark/Lake you can make is listed yet. You get there about 9:20 PM.` Says what
 * the rule needs, not "after 9:20", because a vehicle a few seconds past that time can be listed
 * and still leave no margin (`MIN_TRANSFER_MARGIN_MIN`). CTA lists vehicles only so far ahead.
 */
export function noConnectionSentence(leg: TripLeg, readyAtMs: number): string {
  return `No ${routeLabel(leg)} at ${leg.boardName} you can make is listed yet. You get there about ${formatClockTime(readyAtMs)}.`;
}

export function walkSentence(minutes: number, toName: string): string {
  return minutes <= 0 ? `Then over to ${toName}.` : `Walk ${minutes} min to ${toName}.`;
}

export function arriveSentence(trip: Pick<Trip, 'legs'>, epochMs: number): string {
  const end = trip.legs[trip.legs.length - 1];
  return `Arrive at ${end.alightName} ${formatClockTime(epochMs)}.`;
}

// ── The story the trip screen tells at the top ──

export interface TripStory {
  /** The one thing to know now, as a sentence. */
  lead: string;
  /** What comes after, one sentence each: the walk, the connection, the arrival. */
  lines: string[];
  /** When the rider gets to the end; NaN when it cannot be timed yet. */
  arrivalEpochMs: number;
  /** The rider has reached where the trip ends. */
  done: boolean;
  /** The leg whose vehicles the rider can say they are on next; -1 for none. */
  nextLeg: number;
}

function chainSentences(
  trip: Trip, startLeg: number, readyAtMs: number,
  legOptions: readonly (readonly LegOption[])[], walks: readonly number[]
): { lines: string[]; arrivalEpochMs: number } {
  const plan = planFrom(startLeg, readyAtMs, legOptions, walks);
  const lines: string[] = [];
  for (let k = startLeg; k < trip.legs.length; k++) {
    const connection = plan.connections[k - startLeg];
    if (!connection) {
      const stuckAt = plan.stuckReadyAtMs ?? readyAtMs;
      if (Number.isFinite(stuckAt)) {
        lines.push(noConnectionSentence(trip.legs[k], stuckAt));
      }
      break;
    }
    lines.push(connectionSentence(trip.legs[k], connection));
    if (k < trip.legs.length - 1) {
      lines.push(walkSentence(walks[k] ?? 0, trip.legs[k + 1].boardName));
    }
  }
  if (Number.isFinite(plan.arrivalEpochMs)) {
    lines.push(arriveSentence(trip, plan.arrivalEpochMs));
  }
  return { lines, arrivalEpochMs: plan.arrivalEpochMs };
}

export function tripStory(
  trip: Trip,
  legOptions: readonly (readonly LegOption[])[],
  walks: readonly number[],
  ride: ActiveRide | null,
  progress: RideProgress | null,
  now: number
): TripStory {
  const legs = trip.legs;
  if (!ride || ride.legIndex >= legs.length) {
    const first = legs[0];
    const plans = plansForFirstLeg(legOptions, walks, 1);
    if (!plans.length) {
      return {
        lead: `No ${routeLabel(first)} listed at ${first.boardName} that gets to ${first.alightName} yet.`,
        lines: [], arrivalEpochMs: NaN, done: false, nextLeg: 0
      };
    }
    const { option } = plans[0];
    const minutes = Math.round((option.boardEpochMs - now) / 60_000);
    const lead = option.timetable
      ? `No ${routeLabel(first)} at ${first.boardName} is tracked yet. CTA's timetable has the next one at ${formatClockTime(option.boardEpochMs)}.`
      : minutes <= 1
      ? `The ${routeLabel(first)} at ${first.boardName} is arriving now, ${formatClockTime(option.boardEpochMs)}.`
      : `Next ${routeLabel(first)} at ${first.boardName} in ${minutes} min, ${formatClockTime(option.boardEpochMs)}.`;
    const lines: string[] = Number.isFinite(option.alightEpochMs)
      ? [`Off at ${first.alightName} ${formatClockTime(option.alightEpochMs)}.`]
      : [];
    if (legs.length === 1) {
      return {
        lead, lines: Number.isFinite(option.alightEpochMs) ? [arriveSentence(trip, option.alightEpochMs)] : [],
        arrivalEpochMs: option.alightEpochMs, done: false, nextLeg: 0
      };
    }
    lines.push(walkSentence(walks[0] ?? 0, legs[1].boardName));
    const rest = chainSentences(trip, 1, option.alightEpochMs + (walks[0] ?? 0) * 60_000, legOptions, walks);
    return { lead, lines: [...lines, ...rest.lines], arrivalEpochMs: rest.arrivalEpochMs, done: false, nextLeg: 0 };
  }

  const r = ride.legIndex;
  const leg = legs[r];
  const last = r === legs.length - 1;

  if (ride.waiting && ride.alightedAt === undefined) {
    const option = waitingOption(ride, legOptions[r] ?? []);
    const vehicle = `${Number.isFinite(option.boardEpochMs) ? `${formatClockTime(option.boardEpochMs)} ` : ''}${routeLabel(leg)}`;
    const minutes = Math.round((option.boardEpochMs - now) / 60_000);
    const lead = !Number.isFinite(option.boardEpochMs) || minutes <= 1
      ? `The ${vehicle} you are waiting for is due at ${leg.boardName}.`
      : `Waiting for the ${vehicle} at ${leg.boardName}, in ${minutes} min.`;
    const lines: string[] = Number.isFinite(option.alightEpochMs)
      ? [`Off at ${leg.alightName} ${formatClockTime(option.alightEpochMs)}.`]
      : [];
    if (last) {
      return {
        lead, lines: Number.isFinite(option.alightEpochMs) ? [arriveSentence(trip, option.alightEpochMs)] : [],
        arrivalEpochMs: option.alightEpochMs, done: false, nextLeg: r
      };
    }
    lines.push(walkSentence(walks[r] ?? 0, legs[r + 1].boardName));
    const rest = chainSentences(trip, r + 1, option.alightEpochMs + (walks[r] ?? 0) * 60_000, legOptions, walks);
    return { lead, lines: [...lines, ...rest.lines], arrivalEpochMs: rest.arrivalEpochMs, done: false, nextLeg: r };
  }

  if (ride.alightedAt !== undefined) {
    if (last) {
      return {
        lead: `You made it to ${leg.alightName}, ${formatClockTime(ride.alightedAt)}.`,
        lines: [], arrivalEpochMs: ride.alightedAt, done: true, nextLeg: -1
      };
    }
    const ready = Math.max(now, ride.alightedAt + (walks[r] ?? 0) * 60_000);
    const rest = chainSentences(trip, r + 1, ready, legOptions, walks);
    return {
      lead: walkSentence(walks[r] ?? 0, legs[r + 1].boardName),
      lines: rest.lines, arrivalEpochMs: rest.arrivalEpochMs, done: false, nextLeg: r + 1
    };
  }

  const nextLeg = last ? -1 : r + 1;
  if (!progress) {
    return {
      lead: `On the ${routeLabel(leg)}, ${leg.mode === 'bus' ? 'bus' : 'run'} #${ride.vehicleId}. Waiting on CTA for where it is.`,
      lines: [], arrivalEpochMs: NaN, done: false, nextLeg
    };
  }
  // On the last ride the time off is the arrival, which the trip already shows twice, and the ride
  // shows its stops left: nothing to add.
  if (last) {
    return { lead: '', lines: [], arrivalEpochMs: progress.alightEpochMs, done: false, nextLeg };
  }
  const at = formatClockTime(progress.alightEpochMs);
  const lead = progress.stopsLeft === null
    ? `Off at ${leg.alightName} at ${at}.`
    : `Off at ${leg.alightName} in ${stopsWord(progress.stopsLeft)}, ${at}.`;
  const ready = progress.alightEpochMs + (walks[r] ?? 0) * 60_000;
  const rest = chainSentences(trip, r + 1, ready, legOptions, walks);
  return {
    lead,
    lines: [walkSentence(walks[r] ?? 0, legs[r + 1].boardName), ...rest.lines],
    arrivalEpochMs: rest.arrivalEpochMs, done: false, nextLeg
  };
}
