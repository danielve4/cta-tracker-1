// How far a bus's or train's arrival time at a stop has moved since the app first showed it there.
// Angular-free so the remembering, forgetting and wording are unit-tested; EtaSwingService keeps the
// remembered times in localStorage and the arrivals screens mark the rows.
//
// The first time the app sees a live vehicle headed for a stop, it notes that arrival time. On every
// refresh after, the new time is compared with it, and a row whose time has moved by the rider's
// threshold or more (Settings, 3 min unless changed) shows the first time crossed out above it. The
// first time belongs to one trip past the stop: it is dropped once the vehicle passes, and a train's
// run number that comes back on a later trip starts over, even when the app was closed in between.

import { samePass } from './trip/trip';

/** What one remembered vehicle carries. Short keys, since many sit in localStorage at once. */
export interface SwingBaseline {
  /** The arrival time first shown, epoch ms. */
  f: number;
  /** The arrival time last shown, epoch ms. */
  l: number;
  /** When it was last listed, epoch ms. */
  s: number;
}

/** Keyed `stop|arrival`, where stop is `bus:<stpid>` or `train:<mapid>`. */
export type SwingBaselines = Readonly<Record<string, SwingBaseline>>;

/** The least of a row the tracking reads; a `HeadwayArrival` is one. */
export interface SwingArrival {
  id: string;
  arrivalEpochMs: number;
  status: string;
}

export const ETA_SWING_KEY = 'eta-swing-baselines';
export const ETA_SWING_MINUTES_KEY = 'eta-swing-minutes';

/** What Settings offers. 0 is off. */
export const ETA_SWING_CHOICES = [0, 2, 3, 5, 10] as const;
export type EtaSwingMinutes = (typeof ETA_SWING_CHOICES)[number];
export const DEFAULT_ETA_SWING_MINUTES: EtaSwingMinutes = 3;

/**
 * A vehicle no longer listed whose last time was this close (or already past) has reached the stop,
 * so it is forgotten. One with a time further out may only have dropped from one answer, and is kept.
 */
export const PASSED_GRACE_MS = 2 * 60_000;
/** Anything not listed for this long is forgotten, whatever its time said: a stop not opened since. */
export const FORGET_AFTER_MS = 3 * 60 * 60_000;
/**
 * What localStorage holds is `{ v, times }`. Anything saved without this version is left out: until
 * 1.28.1 a first time could carry over from an earlier trip, and those cannot be told from good ones.
 */
const SAVED_VERSION = 2;
/** How stale `s` may get before it is written again, so a clock tick does not rewrite storage. */
const SEEN_REFRESH_MS = 60_000;

export function parseEtaSwingMinutes(value: string | null): EtaSwingMinutes {
  const minutes = Number(value);
  return value !== null && (ETA_SWING_CHOICES as readonly number[]).includes(minutes)
    ? minutes as EtaSwingMinutes
    : DEFAULT_ETA_SWING_MINUTES;
}

/** A timetable row, a canceled bus or a train on a tracking fault is not tracked live, so it is never compared. */
export function isTrackedLive(arrival: SwingArrival): boolean {
  return arrival.status !== 'scheduled' && arrival.status !== 'canceled' && Number.isFinite(arrival.arrivalEpochMs);
}

/** Reads what localStorage held. Anything malformed is dropped, never thrown. */
export function parseSwingBaselines(value: string | null): SwingBaselines {
  if (!value) {
    return {};
  }
  try {
    const saved = JSON.parse(value) as { v?: unknown; times?: unknown } | null;
    if (saved?.v !== SAVED_VERSION || !saved.times || typeof saved.times !== 'object') {
      return {};
    }
    const out: Record<string, SwingBaseline> = {};
    for (const [key, entry] of Object.entries(saved.times)) {
      const { f, l, s } = (entry ?? {}) as Partial<SwingBaseline>;
      if (Number.isFinite(f) && Number.isFinite(l) && Number.isFinite(s)) {
        out[key] = { f: f!, l: l!, s: s! };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** What `parseSwingBaselines` reads back. */
export function serializeSwingBaselines(baselines: SwingBaselines): string {
  return JSON.stringify({ v: SAVED_VERSION, times: baselines });
}

const entryKey = (stopKey: string, arrivalId: string) => `${stopKey}|${arrivalId}`;

/**
 * Notes what this refresh at `stopKey` lists. A live vehicle seen for the first time keeps the time
 * it was first shown with; one seen before updates its last time, as long as it is still on the same
 * trip past this stop. That is `samePass`, the trip screen's rule, against the time last shown and
 * not the first: a late train slips a little at a time while the app watches, and by up to 20
 * minutes while it is closed, but a run back at the same platform has been to both ends of its line,
 * which takes longer than that even on the Yellow Line (about nine minutes each way, plus the turns).
 * A vehicle this stop no longer lists is forgotten once its last time has come (it passed), and
 * anything not listed for `FORGET_AFTER_MS` is forgotten too. `arrivals` come soonest first, so a run
 * listed twice in one answer is noted for the trip it is on now. Returns the same object when nothing
 * worth saving changed.
 */
export function observeArrivals(
  baselines: SwingBaselines,
  stopKey: string,
  arrivals: readonly SwingArrival[],
  now: number
): SwingBaselines {
  const next: Record<string, SwingBaseline> = {};
  let changed = false;
  const listed = new Set<string>();

  for (const arrival of arrivals) {
    const key = entryKey(stopKey, arrival.id);
    if (!isTrackedLive(arrival) || listed.has(key)) {
      continue;
    }
    listed.add(key);
    const known = baselines[key];
    if (!known || !samePass(arrival.arrivalEpochMs, known.l)) {
      next[key] = { f: arrival.arrivalEpochMs, l: arrival.arrivalEpochMs, s: now };
      changed = true;
    } else if (known.l !== arrival.arrivalEpochMs || now - known.s >= SEEN_REFRESH_MS) {
      next[key] = { f: known.f, l: arrival.arrivalEpochMs, s: now };
      changed = true;
    } else {
      next[key] = known;
    }
  }

  const prefix = `${stopKey}|`;
  for (const [key, known] of Object.entries(baselines)) {
    if (listed.has(key)) {
      continue;
    }
    const passed = key.startsWith(prefix) && known.l <= now + PASSED_GRACE_MS;
    const stale = now - known.s >= FORGET_AFTER_MS;
    if (passed || stale) {
      changed = true;
    } else {
      next[key] = known;
    }
  }

  return changed ? next : baselines;
}

/**
 * The arrival time this vehicle was first shown with on this trip past the stop, epoch ms. Null when
 * it is not tracked live, was never seen, or what is remembered is from an earlier trip.
 */
export function firstShownEpochMs(baselines: SwingBaselines, stopKey: string, arrival: SwingArrival): number | null {
  const known = isTrackedLive(arrival) ? baselines[entryKey(stopKey, arrival.id)] : undefined;
  return known && samePass(arrival.arrivalEpochMs, known.l) ? known.f : null;
}

/** Whole minutes its time here has moved since it was first shown: positive is later, negative sooner. */
export function swingMinutes(baselines: SwingBaselines, stopKey: string, arrival: SwingArrival): number | null {
  const first = firstShownEpochMs(baselines, stopKey, arrival);
  return first === null ? null : Math.round((arrival.arrivalEpochMs - first) / 60_000);
}

/** The swing worth marking: at least `threshold` minutes either way, and never with the setting off. */
export function markedSwing(
  baselines: SwingBaselines,
  stopKey: string,
  arrival: SwingArrival,
  threshold: number
): number | null {
  if (threshold <= 0) {
    return null;
  }
  const minutes = swingMinutes(baselines, stopKey, arrival);
  return minutes !== null && Math.abs(minutes) >= threshold ? minutes : null;
}

/** `+4` for later, `−3` (a true minus sign) for sooner. */
export function swingLabel(minutes: number): string {
  return minutes > 0 ? `+${minutes}` : `−${Math.abs(minutes)}`;
}

/** What a screen reader hears after the row's own words. */
export function swingSpoken(minutes: number): string {
  return minutes > 0
    ? `${minutes} min later than first shown`
    : `${Math.abs(minutes)} min sooner than first shown`;
}

/** The Settings picker's word for a choice. */
export function etaSwingChoiceTitle(minutes: EtaSwingMinutes): string {
  return minutes === 0 ? 'Off' : `${minutes} min`;
}
