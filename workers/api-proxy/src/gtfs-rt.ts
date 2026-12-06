// A small reader for GTFS Realtime feeds (protocol buffers), written out by hand so the Worker
// needs no protobuf library. It reads only the fields a rider screen uses and skips the rest, and
// it filters entities by route before decoding them in full, so a large bus feed stays cheap.
//
// Field numbers are from the GTFS Realtime spec (gtfs-realtime.proto).

export interface FeedHeader {
  version: string;
  timestamp: number;
}

export interface TripRef {
  tripId?: string;
  routeId?: string;
  directionId?: number;
  startTime?: string;
  startDate?: string;
  /** SCHEDULED, ADDED, UNSCHEDULED, CANCELED, REPLACEMENT, DUPLICATED, DELETED. */
  scheduleRelationship?: string;
}

export interface VehicleRef {
  id?: string;
  label?: string;
}

export interface StopTimeUpdate {
  stopSequence?: number;
  stopId?: string;
  arrivalTime?: number;
  arrivalDelay?: number;
  departureTime?: number;
  departureDelay?: number;
  /** SCHEDULED, SKIPPED, NO_DATA, UNSCHEDULED. */
  scheduleRelationship?: string;
}

export interface TripUpdate {
  id: string;
  trip: TripRef;
  vehicle?: VehicleRef;
  timestamp?: number;
  delay?: number;
  stops: StopTimeUpdate[];
}

export interface VehiclePosition {
  id: string;
  trip?: TripRef;
  vehicle?: VehicleRef;
  lat?: number;
  lon?: number;
  bearing?: number;
  speed?: number;
  stopId?: string;
  currentStopSequence?: number;
  /** INCOMING_AT, STOPPED_AT, IN_TRANSIT_TO. */
  currentStatus?: string;
  timestamp?: number;
  /** EMPTY ... FULL, see OCCUPANCY. */
  occupancyStatus?: string;
  occupancyPercentage?: number;
}

export interface AlertEntity {
  id: string;
  activePeriods: { start?: number; end?: number }[];
  routeIds: string[];
  stopIds: string[];
  cause?: string;
  effect?: string;
  header?: string;
  description?: string;
  url?: string;
}

export interface Feed<T> {
  header: FeedHeader;
  entities: T[];
}

const TRIP_RELATIONSHIP = ['SCHEDULED', 'ADDED', 'UNSCHEDULED', 'CANCELED', 'REPLACEMENT', 'REPLACEMENT', 'DUPLICATED', 'DELETED'];
const STOP_RELATIONSHIP = ['SCHEDULED', 'SKIPPED', 'NO_DATA', 'UNSCHEDULED'];
const VEHICLE_STATUS = ['INCOMING_AT', 'STOPPED_AT', 'IN_TRANSIT_TO'];
export const OCCUPANCY = [
  'EMPTY', 'MANY_SEATS_AVAILABLE', 'FEW_SEATS_AVAILABLE', 'STANDING_ROOM_ONLY',
  'CRUSHED_STANDING_ROOM_ONLY', 'FULL', 'NOT_ACCEPTING_PASSENGERS', 'NO_DATA_AVAILABLE', 'NOT_BOARDABLE'
];
const CAUSE = ['', 'UNKNOWN_CAUSE', 'OTHER_CAUSE', 'TECHNICAL_PROBLEM', 'STRIKE', 'DEMONSTRATION', 'ACCIDENT',
  'HOLIDAY', 'WEATHER', 'MAINTENANCE', 'CONSTRUCTION', 'POLICE_ACTIVITY', 'MEDICAL_EMERGENCY'];
const EFFECT = ['', 'NO_SERVICE', 'REDUCED_SERVICE', 'SIGNIFICANT_DELAYS', 'DETOUR', 'ADDITIONAL_SERVICE',
  'MODIFIED_SERVICE', 'OTHER_EFFECT', 'UNKNOWN_EFFECT', 'STOP_MOVED', 'NO_EFFECT', 'ACCESSIBILITY_ISSUE'];

const enumName = (names: string[], value: number): string => names[value] || String(value);

/** A cursor over one protobuf message (or a slice of one). */
class Reader {
  readonly buf: Uint8Array;
  readonly end: number;
  pos: number;

  constructor(buf: Uint8Array, start = 0, end = buf.length) {
    this.buf = buf;
    this.end = end;
    this.pos = start;
  }

  get done(): boolean {
    return this.pos >= this.end;
  }

  /** An unsigned varint, up to 2^53 (plenty for times, ids and counts). */
  varint(): number {
    let result = 0;
    let scale = 1;
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.end) {
        throw new Error('Truncated varint');
      }
      const byte = this.buf[this.pos++];
      result += (byte & 0x7f) * scale;
      if (byte < 0x80) {
        return result;
      }
      scale *= 128;
    }
    throw new Error('Varint too long');
  }

  /** An int32 field: negatives arrive as 10-byte two's-complement varints. */
  int32(): number {
    // Only the low 32 bits matter, and a double can't hold 2^64 - n exactly,
    // so build them with 32-bit integer math and skip the sign-extension bytes.
    let low = 0;
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.end) {
        throw new Error('Truncated varint');
      }
      const byte = this.buf[this.pos++];
      if (i < 5) {
        low |= (byte & 0x7f) << (7 * i);
      }
      if (byte < 0x80) {
        return low | 0;
      }
    }
    throw new Error('Varint too long');
  }

  float(): number {
    const view = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 4);
    this.pos += 4;
    return view.getFloat32(0, true);
  }

  /** The bounds of a length-delimited field, leaving the cursor after it. */
  slice(): [number, number] {
    const length = this.varint();
    const start = this.pos;
    this.pos += length;
    if (this.pos > this.end) {
      throw new Error('Truncated field');
    }
    return [start, this.pos];
  }

  string(): string {
    const [start, end] = this.slice();
    return decoder.decode(this.buf.subarray(start, end));
  }

  sub(): Reader {
    const [start, end] = this.slice();
    return new Reader(this.buf, start, end);
  }

  skip(wireType: number): void {
    switch (wireType) {
      case 0: this.varint(); break;
      case 1: this.pos += 8; break;
      case 2: this.slice(); break;
      case 5: this.pos += 4; break;
      default: throw new Error(`Unsupported wire type ${wireType}`);
    }
  }

  /** Calls `field` for each field in the message; it returns false to have the field skipped. */
  each(field: (number: number, wireType: number) => boolean | void): void {
    while (!this.done) {
      const tag = this.varint();
      const number = Math.floor(tag / 8);
      const wireType = tag & 7;
      if (field(number, wireType) === false) {
        this.skip(wireType);
      }
    }
  }
}

const decoder = new TextDecoder();

function readHeader(r: Reader): FeedHeader {
  const header: FeedHeader = { version: '', timestamp: 0 };
  r.each(n => {
    if (n === 1) header.version = r.string();
    else if (n === 3) header.timestamp = r.varint();
    else return false;
  });
  return header;
}

function readTrip(r: Reader): TripRef {
  const trip: TripRef = {};
  r.each(n => {
    switch (n) {
      case 1: trip.tripId = r.string(); break;
      case 2: trip.startTime = r.string(); break;
      case 3: trip.startDate = r.string(); break;
      case 4: trip.scheduleRelationship = enumName(TRIP_RELATIONSHIP, r.varint()); break;
      case 5: trip.routeId = r.string(); break;
      case 6: trip.directionId = r.varint(); break;
      default: return false;
    }
  });
  return trip;
}

function readVehicle(r: Reader): VehicleRef {
  const vehicle: VehicleRef = {};
  r.each(n => {
    if (n === 1) vehicle.id = r.string();
    else if (n === 2) vehicle.label = r.string();
    else return false;
  });
  return vehicle;
}

function readStopTimeEvent(r: Reader): { time?: number; delay?: number } {
  const event: { time?: number; delay?: number } = {};
  r.each(n => {
    if (n === 1) event.delay = r.int32();
    else if (n === 2) event.time = r.varint();
    else return false;
  });
  return event;
}

function readStopTimeUpdate(r: Reader): StopTimeUpdate {
  const update: StopTimeUpdate = {};
  r.each(n => {
    switch (n) {
      case 1: update.stopSequence = r.varint(); break;
      case 2: { const e = readStopTimeEvent(r.sub()); update.arrivalTime = e.time; update.arrivalDelay = e.delay; break; }
      case 3: { const e = readStopTimeEvent(r.sub()); update.departureTime = e.time; update.departureDelay = e.delay; break; }
      case 4: update.stopId = r.string(); break;
      case 5: update.scheduleRelationship = enumName(STOP_RELATIONSHIP, r.varint()); break;
      default: return false;
    }
  });
  return update;
}

function readTripUpdate(id: string, r: Reader): TripUpdate {
  const update: TripUpdate = { id, trip: {}, stops: [] };
  r.each(n => {
    switch (n) {
      case 1: update.trip = readTrip(r.sub()); break;
      case 2: update.stops.push(readStopTimeUpdate(r.sub())); break;
      case 3: update.vehicle = readVehicle(r.sub()); break;
      case 4: update.timestamp = r.varint(); break;
      case 5: update.delay = r.int32(); break;
      default: return false;
    }
  });
  return update;
}

function readPosition(r: Reader, into: VehiclePosition): void {
  r.each((n, wire) => {
    if (wire !== 5) return false;
    switch (n) {
      case 1: into.lat = r.float(); break;
      case 2: into.lon = r.float(); break;
      case 3: into.bearing = r.float(); break;
      case 5: into.speed = r.float(); break;
      default: return false;
    }
  });
}

function readVehiclePosition(id: string, r: Reader): VehiclePosition {
  const position: VehiclePosition = { id };
  r.each(n => {
    switch (n) {
      case 1: position.trip = readTrip(r.sub()); break;
      case 2: readPosition(r.sub(), position); break;
      case 3: position.currentStopSequence = r.varint(); break;
      case 4: position.currentStatus = enumName(VEHICLE_STATUS, r.varint()); break;
      case 5: position.timestamp = r.varint(); break;
      case 7: position.stopId = r.string(); break;
      case 8: position.vehicle = readVehicle(r.sub()); break;
      case 9: position.occupancyStatus = enumName(OCCUPANCY, r.varint()); break;
      case 10: position.occupancyPercentage = r.varint(); break;
      default: return false;
    }
  });
  return position;
}

/** The first translation of a TranslatedString (CTA publishes English only). */
function readTranslated(r: Reader): string {
  let text = '';
  r.each(n => {
    if (n !== 1 || text) return false;
    const t = r.sub();
    t.each(m => {
      if (m === 1) text = t.string();
      else return false;
    });
  });
  return text;
}

function readAlert(id: string, r: Reader): AlertEntity {
  const alert: AlertEntity = { id, activePeriods: [], routeIds: [], stopIds: [] };
  r.each(n => {
    switch (n) {
      case 1: {
        const t = r.sub();
        const period: { start?: number; end?: number } = {};
        t.each(m => {
          if (m === 1) period.start = t.varint();
          else if (m === 2) period.end = t.varint();
          else return false;
        });
        alert.activePeriods.push(period);
        break;
      }
      case 5: {
        const e = r.sub();
        e.each(m => {
          if (m === 2) alert.routeIds.push(e.string());
          else if (m === 5) alert.stopIds.push(e.string());
          else return false;
        });
        break;
      }
      case 6: alert.cause = enumName(CAUSE, r.varint()); break;
      case 7: alert.effect = enumName(EFFECT, r.varint()); break;
      case 8: alert.url = readTranslated(r.sub()); break;
      case 10: alert.header = readTranslated(r.sub()); break;
      case 11: alert.description = readTranslated(r.sub()); break;
      default: return false;
    }
  });
  return alert;
}

/** The route of a trip update or vehicle position, read without decoding the rest of it. */
function routeOf(buf: Uint8Array, [start, end]: [number, number]): string | undefined {
  const r = new Reader(buf, start, end);
  let route: string | undefined;
  r.each(n => {
    if (n !== 1 || route !== undefined) return false;
    const trip = r.sub();
    trip.each(m => {
      if (m === 5) route = trip.string();
      else return false;
    });
  });
  return route;
}

export type FeedKind = 'trips' | 'vehicles' | 'alerts';

/**
 * Decodes a feed, keeping only entities of `kind` and, for trips and vehicles, only those on one
 * of `routes` (all routes when it is empty). Alerts are kept when they name a listed route or
 * name no route at all.
 */
export function decodeFeed(
  buf: Uint8Array,
  kind: FeedKind,
  routes: ReadonlySet<string> = new Set()
): Feed<TripUpdate | VehiclePosition | AlertEntity> {
  const top = new Reader(buf);
  let header: FeedHeader = { version: '', timestamp: 0 };
  const entities: (TripUpdate | VehiclePosition | AlertEntity)[] = [];
  const wanted = kind === 'trips' ? 3 : kind === 'vehicles' ? 4 : 5;

  top.each(n => {
    if (n === 1) {
      header = readHeader(top.sub());
      return;
    }
    if (n !== 2) return false;
    const entity = top.sub();
    let id = '';
    let body: [number, number] | null = null;
    let deleted = false;
    entity.each(m => {
      if (m === 1) id = entity.string();
      else if (m === 2) deleted = entity.varint() === 1;
      else if (m === wanted) body = entity.slice();
      else return false;
    });
    if (!body || deleted) return;
    const span: [number, number] = body;
    if (kind !== 'alerts' && routes.size > 0) {
      const route = routeOf(buf, span);
      if (route === undefined || !routes.has(route)) return;
    }
    const r = new Reader(buf, span[0], span[1]);
    if (kind === 'trips') {
      entities.push(readTripUpdate(id, r));
    } else if (kind === 'vehicles') {
      entities.push(readVehiclePosition(id, r));
    } else {
      const alert = readAlert(id, r);
      if (routes.size === 0 || alert.routeIds.length === 0 || alert.routeIds.some(rt => routes.has(rt))) {
        entities.push(alert);
      }
    }
  });
  return { header, entities };
}
