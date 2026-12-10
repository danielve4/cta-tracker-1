// Following a bus or train by the number a rider can read on it, and where a picked destination
// stands on the followed vehicle's way. Angular-free so it is unit-tested; the Routes form and the
// two follow screens only draw what this returns.
//
// What each number is (checked against CTA's feeds in December 2026):
// - A bus's fleet number, painted on the bus, is Bus Tracker's `vid`, so it follows as typed.
// - A train is followed by its run number, three digits in a small window at the front of the first
//   car. Train Tracker wants all three (Green Line run 015 is not found as 15). The four-digit
//   numbers on each car's side are car numbers, which no CTA feed carries: GTFS Realtime labels a
//   train by run number too ("Red Line #828").

export type VehicleKind = 'bus' | 'train';

/** The Holiday Train runs as 1225, the one four-digit run number. */
const HOLIDAY_RUN = '1225';

/**
 * The number to follow, from what was typed: digits only ("#842", "Run 842" and " 842 " all read
 * 842), a bus without leading zeros and a run padded to three digits. Null when there is no number.
 */
export function readVehicleNumber(kind: VehicleKind, typed: string): string | null {
  const digits = (typed ?? '').replace(/[^0-9]/g, '');
  if (!digits || digits.length > 5) {
    return null;
  }
  if (kind === 'bus') {
    const bus = digits.replace(/^0+/, '');
    return bus || null;
  }
  const run = digits.length < 3 ? digits.padStart(3, '0') : digits;
  return /^0+$/.test(run) ? null : run;
}

/** A train number that is likely a car number: four digits or more, other than the Holiday Train. */
export function looksLikeCarNumber(run: string): boolean {
  return run.length >= 4 && run !== HOLIDAY_RUN;
}

/** Where the follow screen for a vehicle is, as router commands. */
export function followCommands(kind: VehicleKind, id: string): string[] {
  return kind === 'bus' ? ['/follow', id] : ['/train-follow', id];
}

/** What to say when CTA lists no vehicle by that number, with where to find the right one. */
export function notFoundWords(kind: VehicleKind, id: string): string {
  if (kind === 'bus') {
    return `CTA has no bus #${id} in service right now. Check the four-digit number on the bus.`;
  }
  if (looksLikeCarNumber(id)) {
    return `No train is running as run ${id}. That looks like a car number, the four digits on the side of a car, which CTA does not share. Follow the run number instead: three digits in a small window at the front of the first car.`;
  }
  return `No train is running as run ${id} right now. The run number is the three digits in a small window at the front of the first car.`;
}

/** One stop the vehicle will reach, in the order it reaches them. */
export interface StopAhead {
  id: string;
  name: string;
}

/** Where the destination stands for the followed vehicle. */
export type DestinationState =
  /** Listed with a time: `index` stops are listed before it (0 is the next stop). */
  | { kind: 'timed'; index: number }
  /** On the way but past what CTA times yet: `stopsAway` counted along the route. */
  | { kind: 'untimed'; stopsAway: number }
  /** Behind the vehicle now. */
  | { kind: 'passed' }
  /** Nothing to go on yet (no answer, or the route's stops have not loaded). */
  | { kind: 'unknown' };

/**
 * Where `destinationId` is for a vehicle whose timed stops are `listed` (in order) and whose route
 * runs `routeStops` (in order, or empty when not known). Train Tracker times a train all the way to
 * its terminal, so for a train `routeStops` is left empty and a stop it no longer lists is behind it.
 * Bus Tracker times a bus only about half an hour ahead, so a bus needs the route to tell a stop
 * further on from one it has passed.
 */
export function destinationState(
  destinationId: string,
  listed: readonly string[],
  routeStops: readonly string[],
  listsWholeTrip: boolean
): DestinationState {
  if (!destinationId || !listed.length) {
    return { kind: 'unknown' };
  }
  const index = listed.indexOf(destinationId);
  if (index >= 0) {
    return { kind: 'timed', index };
  }
  if (listsWholeTrip) {
    return { kind: 'passed' };
  }
  const next = routeStops.indexOf(listed[0]);
  const destination = routeStops.indexOf(destinationId);
  if (next < 0 || destination < 0) {
    return { kind: 'unknown' };
  }
  return destination > next ? { kind: 'untimed', stopsAway: destination - next } : { kind: 'passed' };
}

/**
 * The stops a destination can be picked from: the route's stops from the vehicle's next stop on,
 * when the route is known and serves that stop, else the timed stops alone. Each appears once.
 */
export function stopsAhead(listed: readonly StopAhead[], routeStops: readonly StopAhead[]): StopAhead[] {
  const next = listed[0]?.id;
  const from = next ? routeStops.findIndex(stop => stop.id === next) : -1;
  const source = from >= 0 ? routeStops.slice(from) : listed;
  const seen = new Set<string>();
  return source.filter(stop => stop.id && !seen.has(stop.id) && !!seen.add(stop.id));
}

/** "Next stop", "1 stop before it", "3 stops before it": how many stops come before the destination. */
export function stopsBeforeWords(count: number): string {
  if (count <= 0) {
    return 'Next stop';
  }
  return count === 1 ? '1 stop before it' : `${count} stops before it`;
}
