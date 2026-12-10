// Turning CTA's answers into what the trip screen works with: the vehicles a leg can be ridden on
// (from the arrivals at its two stops, asked in one call) and how far along the ridden vehicle is
// (from following it). Angular-free so it is unit-tested.

import type { BustimeResponse, Prd } from '../../busResponse';
import type { TrainApiResponse, TrainEta } from '../../trainResponse';
import { busArrivalTimes, parseTrainTime } from '../arrival-time';
import { busChange, isHiddenPrediction } from '../bus-change';
import { busDestinationEta, matchBusDestination } from '../bus-destination';
import { matchDestinationArrival } from '../../train-arrivals/destination-eta';
import type { LegOption, OptionStatus, RideProgress, TripLeg } from './trip';
import type { TimetableRide } from '../timetable';

// ── Buses ──

/** The bus would not let the rider on (canceled, or drop-off only) or CTA says not to show it. */
function unboardable(prd: Prd): boolean {
  const kind = busChange(prd)?.kind;
  return isHiddenPrediction(prd) || kind === 'canceled' || kind === 'drop-off-only';
}

/**
 * The buses on this leg's route that stop at its boarding stop and get to where the rider gets
 * off, from `/busstoparrivals?stopId=board,alight`. Bus Tracker predicts only so far ahead, so a bus
 * later than every bus listed at the alight stop (or any bus, when none is listed there yet) is kept
 * with its time there unknown (`alightEpochMs` NaN): it is most likely just past where predictions
 * reach. One sooner than a bus that is listed there, but missing itself, is a short trip or headed
 * elsewhere, and is left out: it is not a way to make this trip.
 */
export function busLegOptions(
  response: BustimeResponse | null | undefined,
  leg: TripLeg,
  receivedAt: number,
  now: number
): LegOption[] {
  const prds = (response?.prd ?? []).filter(prd => prd.rt === leg.route);
  const atAlight = prds.filter(prd => String(prd.stpid) === leg.alightId && !isHiddenPrediction(prd));
  const matched: LegOption[] = [];
  const unmatched: LegOption[] = [];
  for (const prd of prds) {
    if (String(prd.stpid) !== leg.boardId || unboardable(prd)) {
      continue;
    }
    if (leg.direction && prd.rtdir && prd.rtdir !== leg.direction) {
      continue;
    }
    const times = busArrivalTimes(prd, receivedAt, now);
    const delayed = busChange(prd)?.kind === 'delayed' || prd.dly === true;
    const option: LegOption = {
      vehicleId: String(prd.vid),
      boardEpochMs: Number.isFinite(times.arrivalEpochMs) ? times.arrivalEpochMs : receivedAt,
      alightEpochMs: NaN,
      status: times.prdctdn === 'DUE' ? 'due' : delayed ? 'delayed' : '',
      headsign: prd.des,
      scheduled: false
    };
    const there = matchBusDestination(prd, atAlight);
    const eta = there ? busDestinationEta(prd, times.arrivalEpochMs, there, leg.alightName, receivedAt) : undefined;
    if (eta) {
      matched.push({ ...option, alightEpochMs: eta.epochMs });
    } else {
      unmatched.push(option);
    }
  }
  const lastMatched = Math.max(-Infinity, ...matched.map(option => option.boardEpochMs));
  const beyond = unmatched.filter(option => option.boardEpochMs > lastMatched);
  return [...matched, ...beyond].sort((a, b) => a.boardEpochMs - b.boardEpochMs);
}

/**
 * Following the bus (`/busfollow?vehicleId=`): its predictions come in route order, so the stops
 * before the alight stop are the ones still to pass. Null once the alight stop is no longer listed.
 */
export function busRideProgress(
  prds: readonly Prd[] | null | undefined,
  leg: TripLeg,
  receivedAt: number,
  now: number
): RideProgress | null {
  const list = (prds ?? []).filter(prd => !isHiddenPrediction(prd));
  const index = list.findIndex(prd => String(prd.stpid) === leg.alightId);
  if (index < 0) {
    return null;
  }
  const alightEpochMs = busArrivalTimes(list[index], receivedAt, now).arrivalEpochMs;
  const progress: RideProgress = {
    stopsLeft: index + 1,
    alightEpochMs: Number.isFinite(alightEpochMs) ? alightEpochMs : receivedAt,
    nextStop: list[0].stpnm || undefined
  };
  // Still to reach the boarding stop: the rider cannot be on it yet.
  const boardIndex = list.findIndex(prd => String(prd.stpid) === leg.boardId);
  if (boardIndex >= 0 && boardIndex < index) {
    progress.stopsLeft = index - boardIndex;
    progress.boardEpochMs = busArrivalTimes(list[boardIndex], receivedAt, now).arrivalEpochMs;
  }
  return progress;
}

// ── Trains ──

function trainEpoch(eta: TrainEta, response: TrainApiResponse, receivedAt: number): number {
  const responseTime = parseTrainTime(response.ctatt.tmst);
  const apiNow = Number.isFinite(responseTime) ? responseTime : parseTrainTime(eta.prdt);
  return receivedAt + (parseTrainTime(eta.arrT) - apiNow);
}

function trainOptionStatus(eta: TrainEta): OptionStatus {
  if (eta.isApp === '1') {
    return 'due';
  }
  if (eta.isDly === '1') {
    return 'delayed';
  }
  return eta.isSch === '1' || eta.isFlt === '1' ? 'scheduled' : '';
}

/**
 * The runs on this leg's line that stop at the boarding station and reach the alight station after
 * it, from `/trainstoparrivals?stopId=board,alight`. The direction falls out of the match: a train
 * going the other way never reaches the alight station after the boarding one.
 */
export function trainLegOptions(
  response: TrainApiResponse | null | undefined,
  leg: TripLeg,
  receivedAt: number,
  headsPast?: (headsign: string) => boolean
): LegOption[] {
  const etas = response?.ctatt?.eta;
  if (!response || !etas?.length) {
    return [];
  }
  const onLine = etas.filter(eta => eta.rt === leg.route);
  const atAlight = onLine.filter(eta => eta.staId === leg.alightId);
  const options: LegOption[] = [];
  const unmatched: { eta: TrainEta; option: LegOption }[] = [];
  const headsigns = new Set<string>();
  for (const eta of onLine) {
    if (eta.staId !== leg.boardId) {
      continue;
    }
    const boardEpochMs = trainEpoch(eta, response, receivedAt);
    if (!Number.isFinite(boardEpochMs)) {
      continue;
    }
    const option: LegOption = {
      vehicleId: eta.rn,
      boardEpochMs,
      alightEpochMs: NaN,
      status: trainOptionStatus(eta),
      headsign: eta.destNm,
      scheduled: eta.isSch === '1' || eta.isFlt === '1'
    };
    const there = matchDestinationArrival(eta, atAlight);
    const alightEpochMs = there ? trainEpoch(there, response, receivedAt) : NaN;
    if (Number.isFinite(alightEpochMs)) {
      options.push({ ...option, alightEpochMs });
      headsigns.add(eta.destNm);
    } else {
      unmatched.push({ eta, option });
    }
  }
  // A train headed for the same terminal as one that gets there, or signed for a station at or past
  // the alight station along the line (`headsPast`), but later than every train listed there, is most
  // likely just past how far ahead CTA lists the far station: keep it with its time there unknown, as
  // for buses. CTA never times a train into some terminals at all (Forest Park), and a train still at
  // its own terminal is timed nowhere else, so the line's order is often the only sign it gets there.
  // The headsign, not the platform, says it runs the right way: near a terminal CTA lists a train that
  // has yet to turn on the platform it will leave from.
  const lastMatched = Math.max(-Infinity, ...options.map(option => option.boardEpochMs));
  for (const { eta, option } of unmatched) {
    const reaches = headsigns.has(eta.destNm) || !!headsPast?.(eta.destNm);
    if (reaches && option.boardEpochMs > lastMatched) {
      options.push(option);
    }
  }
  return options.sort((a, b) => a.boardEpochMs - b.boardEpochMs);
}

/** Following the run (`/trainfollow?vehicleId=`): the stations still ahead come in order. */
export function trainRideProgress(
  response: TrainApiResponse | null | undefined,
  leg: TripLeg,
  receivedAt: number
): RideProgress | null {
  const etas = response?.ctatt?.eta ?? [];
  const index = etas.findIndex(eta => eta.staId === leg.alightId);
  if (!response || index < 0) {
    return null;
  }
  const alightEpochMs = trainEpoch(etas[index], response, receivedAt);
  if (!Number.isFinite(alightEpochMs)) {
    return null;
  }
  const progress: RideProgress = { stopsLeft: index + 1, alightEpochMs, nextStop: etas[0].staNm || undefined };
  // Still to reach the boarding station: the rider cannot be on it yet. A Loop run may list a station
  // twice, so only a listing before the alight station counts.
  const boardIndex = etas.findIndex(eta => eta.staId === leg.boardId);
  if (boardIndex >= 0 && boardIndex < index) {
    progress.stopsLeft = index - boardIndex;
    progress.boardEpochMs = trainEpoch(etas[boardIndex], response, receivedAt);
  }
  return progress;
}

/**
 * When following by id comes back empty, the ridden bus may still be listed at the alight stop in
 * that stop's arrivals; that is enough to keep the arrival time going (with no stop count).
 */
export function busAlightFromArrivals(
  response: BustimeResponse | null | undefined,
  leg: TripLeg,
  vehicleId: string,
  receivedAt: number,
  now: number
): RideProgress | null {
  const prd = (response?.prd ?? []).find(p =>
    String(p.stpid) === leg.alightId && String(p.vid) === vehicleId && !isHiddenPrediction(p));
  if (!prd) {
    return null;
  }
  const alightEpochMs = busArrivalTimes(prd, receivedAt, now).arrivalEpochMs;
  return { stopsLeft: null, alightEpochMs: Number.isFinite(alightEpochMs) ? alightEpochMs : receivedAt };
}

/** The same for a train: the run among the alight station's arrivals. */
export function trainAlightFromArrivals(
  response: TrainApiResponse | null | undefined,
  leg: TripLeg,
  vehicleId: string,
  receivedAt: number
): RideProgress | null {
  const eta = (response?.ctatt?.eta ?? []).find(e =>
    e.staId === leg.alightId && e.rn === vehicleId && e.rt === leg.route);
  if (!response || !eta) {
    return null;
  }
  const alightEpochMs = trainEpoch(eta, response, receivedAt);
  return Number.isFinite(alightEpochMs) ? { stopsLeft: null, alightEpochMs } : null;
}

// ── A vehicle on its way to the boarding stop ──

/** Where a vehicle still coming to the rider is: the stop it is heading to next, and how far off. */
export interface VehicleApproach {
  nextStop: string;
  /** Stops it makes before the boarding stop (0: the next stop is the boarding stop); null when not listed. */
  stopsAway: number | null;
}

function approach(names: readonly string[], boardIndex: number): VehicleApproach | null {
  const nextStop = names[0];
  return nextStop ? { nextStop, stopsAway: boardIndex < 0 ? null : boardIndex } : null;
}

/** From following a bus by id: its upcoming stops in order, the first being the one it heads to next. */
export function busApproach(prds: readonly Prd[] | null | undefined, leg: TripLeg): VehicleApproach | null {
  const list = (prds ?? []).filter(prd => !isHiddenPrediction(prd));
  return approach(list.map(prd => prd.stpnm), list.findIndex(prd => String(prd.stpid) === leg.boardId));
}

/**
 * From following a train by run: its upcoming stations in order. A Loop train lists some stations
 * twice, so the boarding station's first listing is the one it is coming to.
 */
export function trainApproach(response: TrainApiResponse | null | undefined, leg: TripLeg): VehicleApproach | null {
  const etas = response?.ctatt?.eta ?? [];
  return approach(etas.map(eta => eta.staNm), etas.findIndex(eta => eta.staId === leg.boardId));
}

/** "Heading to Clark/Lake, 2 stops before Monroe", or "Next stop is Monroe" when it is coming in. */
export function approachWords(where: VehicleApproach, boardName: string): string {
  if (where.stopsAway === 0) {
    return `Next stop is ${boardName}`;
  }
  if (where.stopsAway === null) {
    return `Heading to ${where.nextStop}`;
  }
  const away = where.stopsAway === 1 ? '1 stop' : `${where.stopsAway} stops`;
  return `Heading to ${where.nextStop}, ${away} before ${boardName}`;
}

/** How far a timetable ride's departure may sit from a vehicle's live time here and still be its trip. */
export const RIDE_MATCH_MS = 30 * 60_000;

/**
 * Fills in a time off for each vehicle CTA has not timed at the alight stop yet (past where its
 * predictions reach, or a terminal it never times), from CTA's timetable: the scheduled ride
 * nearest its live time here, its length added to that time. Vehicles CTA has timed are left alone,
 * and so is one with no scheduled ride near it.
 */
export function estimateAlights(options: readonly LegOption[], rides: readonly (TimetableRide | null)[]): LegOption[] {
  const known = rides.filter((ride): ride is TimetableRide =>
    !!ride && Number.isFinite(ride.board) && Number.isFinite(ride.alight) && ride.alight > ride.board);
  return options.map(option => {
    if (Number.isFinite(option.alightEpochMs) || !known.length) {
      return option;
    }
    let best: TimetableRide | null = null;
    for (const ride of known) {
      const gap = Math.abs(ride.board - option.boardEpochMs);
      if (gap <= RIDE_MATCH_MS && (!best || gap < Math.abs(best.board - option.boardEpochMs))) {
        best = ride;
      }
    }
    return best
      ? { ...option, alightEpochMs: option.boardEpochMs + (best.alight - best.board), estimated: true }
      : option;
  });
}
