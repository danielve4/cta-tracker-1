// Reads the API proxy's answers: Train Tracker's body as CTA sent it, and Bus Tracker's without its
// wrapper. An answer that is not one (an error, a refused key, a spent daily limit) is null, never an
// empty list, or every bus on its way would look like it had just come.

import type { Answer, Sighting } from './tracker';

interface TrainEta {
  staId: string;
  rn: string;
  rt: string;
  destNm: string;
  trDr: string;
  arrT: string;
  isSch: string;
  isDly: string;
  isFlt: string;
}

interface TrainAnswer {
  ctatt?: { errCd?: string; eta?: TrainEta | TrainEta[] };
}

interface BusPrediction {
  stpid: string | number;
  vid?: string | number;
  rt: string;
  rtdir: string;
  des: string;
  prdtm: string;
  tatripid?: string | number;
  dly?: boolean | string;
  dyn?: number;
}

interface BusAnswer {
  prd?: BusPrediction[];
  error?: { stpid?: string; msg?: string }[];
}

/** Bus Tracker's dynamic actions: 1 and 18 cancel the trip; 16 and 17 must not be shown at all. */
const CANCELED = new Set([1, 18]);
const INVALIDATED = new Set([16, 17]);

/** The trains of one line at these stations, or null when Train Tracker did not answer. */
export function readTrains(body: unknown, stops: string[], line: string, chicagoOffset: number): Answer | null {
  const ctatt = (body as TrainAnswer | null)?.ctatt;
  if (!ctatt || ctatt.errCd !== '0') {
    return null;
  }
  const etas = ctatt.eta ? (Array.isArray(ctatt.eta) ? ctatt.eta : [ctatt.eta]) : [];
  const sightings: Sighting[] = [];
  for (const eta of etas) {
    const arrives = parseTrainTime(eta.arrT, chicagoOffset);
    if (eta.rt !== line || !eta.rn || arrives === null) {
      continue;
    }
    sightings.push({
      stop: String(eta.staId),
      route: eta.rt,
      dir: String(eta.trDr ?? ''),
      vehicle: String(eta.rn),
      trip: '',
      dest: eta.destNm ?? '',
      eta: arrives,
      live: eta.isSch !== '1' && eta.isFlt !== '1',
      delayed: eta.isDly === '1',
      canceled: false
    });
  }
  return { stops, sightings };
}

/** The buses of one route (or of every route, for null) at these stops, or null when Bus Tracker did not answer. */
export function readBuses(body: unknown, stops: string[], route: string | null, chicagoOffset: number): Answer | null {
  const answer = body as BusAnswer | null;
  const predictions = Array.isArray(answer?.prd) ? answer.prd : null;
  const errors = Array.isArray(answer?.error) ? answer.error : null;
  // A stop with nothing coming has an error of its own; one that names no stop is the whole call's.
  if (!predictions && (!errors || errors.some(error => !error.stpid))) {
    return null;
  }
  const sightings: Sighting[] = [];
  for (const prd of predictions ?? []) {
    const arrives = parseBusTime(prd.prdtm, chicagoOffset);
    const trip = prd.tatripid === undefined ? '' : String(prd.tatripid);
    if ((route !== null && String(prd.rt) !== route) || INVALIDATED.has(Number(prd.dyn)) || !trip || arrives === null) {
      continue;
    }
    sightings.push({
      stop: String(prd.stpid),
      route: String(prd.rt),
      dir: prd.rtdir ?? '',
      vehicle: prd.vid === undefined ? '' : String(prd.vid),
      trip,
      dest: prd.des ?? '',
      eta: arrives,
      live: !!prd.vid,
      delayed: prd.dly === true || prd.dly === 'true',
      canceled: CANCELED.has(Number(prd.dyn))
    });
  }
  return { stops, sightings };
}

/** Train Tracker's "2026-12-22T18:45:00", Chicago wall clock, as epoch seconds. */
export function parseTrainTime(text: string | undefined, chicagoOffset: number): number | null {
  const wall = Date.parse(`${text}Z`);
  return Number.isNaN(wall) ? null : wall / 1000 - chicagoOffset;
}

/** Bus Tracker's "20261222 18:45", Chicago wall clock, as epoch seconds. */
export function parseBusTime(text: string | undefined, chicagoOffset: number): number | null {
  const match = /^(\d{4})(\d{2})(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?/.exec(text ?? '');
  return match ? wallClock(match.slice(1).map(part => Number(part ?? 0)), chicagoOffset) : null;
}

function wallClock([year, month, day, hour, minute, second]: number[], chicagoOffset: number): number {
  return Date.UTC(year, month - 1, day, hour, minute, second) / 1000 - chicagoOffset;
}

const CHICAGO = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric'
});

/** Chicago's offset from UTC now, in seconds (-21600 in winter). One lookup serves a whole run. */
export function chicagoOffsetSeconds(now: number): number {
  const parts = Object.fromEntries(
    CHICAGO.formatToParts(new Date(now * 1000)).map(part => [part.type, Number(part.value)])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) / 1000 - now;
}
