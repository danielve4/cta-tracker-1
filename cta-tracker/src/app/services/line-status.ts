// The Line Status page (Settings > Line Status, off by default): what a line is doing right now,
// from two sources.
//
// - Train Tracker's `ttpositions` (`/trainpositions`): every train on a line, where it is headed
//   and its next stop. Works with the app's existing key.
// - CTA's GTFS Realtime feeds (`/gtfsrt`, which CTA labels beta): how full each vehicle is
//   (VehiclePositions occupancy) and trips CTA has canceled (TripUpdates). These need a CTA GTFS
//   Realtime key, set on the proxy as CTA_GTFS_KEY; until then the page says so and shows the rest.
//
// Angular-free and unit-tested. The Worker's GTFS Realtime JSON is the shape `decodeFeed` in
// workers/api-proxy/src/gtfs-rt.ts writes.

export interface GtfsTrip {
  tripId?: string;
  startTime?: string;
  startDate?: string;
  scheduleRelationship?: string;
  routeId?: string;
  directionId?: number;
}

export interface GtfsVehicle {
  id: string;
  trip?: GtfsTrip;
  lat?: number;
  lon?: number;
  vehicle?: { id?: string; label?: string };
  occupancyStatus?: string;
  occupancyPercentage?: number;
  timestamp?: number;
}

export interface GtfsStopUpdate {
  stopSequence?: number;
  stopId?: string;
  arrivalTime?: number;
  departureTime?: number;
  scheduleRelationship?: string;
}

export interface GtfsTripUpdate {
  id: string;
  trip: GtfsTrip;
  stops: GtfsStopUpdate[];
  vehicle?: { id?: string; label?: string };
}

export interface GtfsFeed<T> {
  header: { version: string; timestamp: number };
  entities: T[];
}

export interface PositionTrain {
  rn: string;
  destNm: string;
  trDr: string;
  nextStaNm: string;
  isApp: string;
  isDly: string;
  lat?: string;
  lon?: string;
}

export interface TrainPositionsResponse {
  ctatt: {
    tmst?: string;
    errCd: string;
    errNm: string | null;
    route?: OneOrMany<{ '@name': string; train?: OneOrMany<PositionTrain> }>;
  };
}

type OneOrMany<T> = T | T[] | null | undefined;

export type CrowdingLevel = 'seats' | 'few-seats' | 'standing' | 'full';

export interface Crowding {
  level: CrowdingLevel;
  label: string;
}

export interface LineTrain {
  run: string;
  destination: string;
  nextStation: string;
  /** Train Tracker's direction code, '1' or '5'. */
  direction: string;
  approaching: boolean;
  delayed: boolean;
  crowding: Crowding | null;
}

export interface CanceledTrip {
  tripId: string;
  /** When the trip was due to leave its first stop. */
  startsAt: Date;
}

/** Occupancy, in a rider's words. Statuses that say nothing (no data, not boardable) give null. */
export function crowdingFor(status: string | undefined): Crowding | null {
  switch (status) {
    case 'EMPTY':
    case 'MANY_SEATS_AVAILABLE':
      return { level: 'seats', label: 'Seats open' };
    case 'FEW_SEATS_AVAILABLE':
      return { level: 'few-seats', label: 'Few seats' };
    case 'STANDING_ROOM_ONLY':
      return { level: 'standing', label: 'Standing room' };
    case 'CRUSHED_STANDING_ROOM_ONLY':
    case 'FULL':
    case 'NOT_ACCEPTING_PASSENGERS':
      return { level: 'full', label: 'Packed' };
    default:
      return null;
  }
}

/** A run or bus number without the zero padding one source adds and the other does not. */
export function vehicleKey(value: string | undefined): string {
  return (value ?? '').trim().replace(/^0+(?=\d)/, '');
}

/** Each vehicle's crowding, by its run or bus number (the label, else the id). */
export function crowdingByVehicle(feed: GtfsFeed<GtfsVehicle> | undefined): Map<string, Crowding> {
  const byVehicle = new Map<string, Crowding>();
  for (const entity of feed?.entities ?? []) {
    const crowding = crowdingFor(entity.occupancyStatus);
    const key = vehicleKey(entity.vehicle?.label || entity.vehicle?.id);
    if (crowding && key) {
      byVehicle.set(key, crowding);
    }
  }
  return byVehicle;
}

/** The trains Train Tracker has on the line, with crowding where the GTFS feed gives it. */
export function trainsOnLine(response: TrainPositionsResponse | undefined, crowding: Map<string, Crowding>): LineTrain[] {
  const routes = asArray(response?.ctatt?.route);
  return routes.flatMap(route => asArray(route.train)).map(train => ({
    run: train.rn,
    destination: train.destNm,
    nextStation: train.nextStaNm,
    direction: train.trDr,
    approaching: train.isApp === '1',
    delayed: train.isDly === '1',
    crowding: crowding.get(vehicleKey(train.rn)) ?? null
  }));
}

/** Trains grouped by direction code, '1' first, each group in CTA's order. */
export function byDirection(trains: LineTrain[]): { direction: string; trains: LineTrain[] }[] {
  const groups = new Map<string, LineTrain[]>();
  for (const train of trains) {
    groups.set(train.direction, [...(groups.get(train.direction) ?? []), train]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([direction, list]) => ({ direction, trains: list }));
}

/**
 * Trips CTA has canceled that were due to start between `before` minutes ago and `ahead` minutes
 * from now, soonest first.
 */
export function canceledTrips(feed: GtfsFeed<GtfsTripUpdate> | undefined, now: Date, before = 30, ahead = 180): CanceledTrip[] {
  const from = now.getTime() - before * 60_000;
  const to = now.getTime() + ahead * 60_000;
  return (feed?.entities ?? [])
    .filter(update => update.trip?.scheduleRelationship === 'CANCELED')
    .map(update => ({ tripId: update.trip.tripId ?? update.id, startsAt: tripStart(update) }))
    .filter((trip): trip is CanceledTrip => trip.startsAt !== null
      && trip.startsAt.getTime() >= from && trip.startsAt.getTime() <= to)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** Trips still running that CTA says will skip at least one stop. */
export function tripsSkippingStops(feed: GtfsFeed<GtfsTripUpdate> | undefined): number {
  return (feed?.entities ?? []).filter(update =>
    update.trip?.scheduleRelationship !== 'CANCELED'
    && update.stops?.some(stop => stop.scheduleRelationship === 'SKIPPED')).length;
}

/** How many vehicles sit at each crowding level, busiest last, for a one-line summary. */
export function crowdingSummary(crowding: Iterable<Crowding>): { level: CrowdingLevel; label: string; count: number }[] {
  const order: CrowdingLevel[] = ['seats', 'few-seats', 'standing', 'full'];
  const counts = new Map<CrowdingLevel, { label: string; count: number }>();
  for (const { level, label } of crowding) {
    const entry = counts.get(level) ?? { label, count: 0 };
    entry.count++;
    counts.set(level, entry);
  }
  return order.filter(level => counts.has(level)).map(level => ({ level, ...counts.get(level)! }));
}

/**
 * A trip's scheduled start: GTFS start_date (YYYYMMDD) and start_time (HH:MM:SS, which runs past
 * 24:00 for trips after midnight), read as Chicago wall-clock; else its first stop's time.
 */
export function tripStart(update: GtfsTripUpdate): Date | null {
  const date = update.trip?.startDate?.match(/^(\d{4})(\d{2})(\d{2})$/);
  const time = update.trip?.startTime?.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (date && time) {
    const [, y, mo, d] = date;
    const [, h, mi, s] = time;
    return new Date(+y, +mo - 1, +d, +h, +mi, +s);
  }
  const first = update.stops?.find(stop => stop.departureTime || stop.arrivalTime);
  const seconds = first?.departureTime || first?.arrivalTime;
  return seconds ? new Date(seconds * 1000) : null;
}

function asArray<T>(value: OneOrMany<T>): T[] {
  if (value === null || value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}
