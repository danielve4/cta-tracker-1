// Turns a minute-by-minute look at CTA's predictions into one record per bus or train per stop: what
// CTA said when it was 20, 15, 10, 5 and 2 minutes away, and when it really came.
//
// CTA never says "arrived". A stop lists a vehicle until it has been, so one that drops off the
// list once its time has come is taken to have arrived, and one that drops off earlier vanished.
// Looking once a minute makes an arrival good to about a minute.
//
// No I/O here: it takes the last minute's state and CTA's answers, and returns the next state and
// the visits that ended.

/** One vehicle listed at one stop, from either tracker. Times are epoch seconds. */
export interface Sighting {
  stop: string;
  route: string;
  dir: string;
  vehicle: string;
  /** Bus Tracker's trip id; empty for trains, which keep a run number all day. */
  trip: string;
  dest: string;
  eta: number;
  /** False for a timetable time, or a train Train Tracker lost track of. */
  live: boolean;
  delayed: boolean;
  canceled: boolean;
}

/** What one call answered: the stops it covered, listed or not, and everything they list. */
export interface Answer {
  stops: string[];
  sightings: Sighting[];
}

export type Outcome = 'arrived' | 'vanished' | 'canceled' | 'scheduled';

/** One finished visit, as it is saved. */
export interface Visit {
  stop: string;
  route: string;
  dir: string;
  vehicle: string;
  trip: string;
  dest: string;
  outcome: Outcome;
  endedAt: number;
  arrivedAt: number | null;
  lastEta: number;
  /** One per entry of HORIZONS_MIN. */
  etas: (number | null)[];
  liveSince: number | null;
  delayed: boolean;
}

/** A vehicle still on its way to a stop. */
export interface Pending {
  stop: string;
  route: string;
  dir: string;
  vehicle: string;
  trip: string;
  dest: string;
  eta: number;
  live: boolean;
  liveSince: number | null;
  delayed: boolean;
  canceled: boolean;
  /** When the stop last listed it. */
  seenAt: number;
  /** When the stop first answered without it; null while it is listed. */
  missingSince: number | null;
  etas: (number | null)[];
}

export type PendingByKey = Record<string, Pending>;

/** The distances, in minutes, at which CTA's prediction is kept. */
export const HORIZONS_MIN = [20, 15, 10, 5, 2] as const;

/** A prediction counts for a horizon from that many minutes out down to this much less. */
const HORIZON_WINDOW_S = 120;
/** Vehicles further out than this are not followed yet: nothing is kept about them. */
const FOLLOW_FROM_S = HORIZONS_MIN[0] * 60 + 60;
/** It arrived if it dropped off the list no more than this long before its time. */
const ARRIVED_SLACK_S = 90;
/** Not looked at for longer than this, nobody can say when it came: it is dropped, not guessed. */
export const BLIND_S = 180;
/** The same run listed again this much later is its next trip, not a longer wait. */
const NEXT_PASS_S = 20 * 60;

export function track(
  pending: PendingByKey,
  answers: Answer[],
  now: number
): { pending: PendingByKey; visits: Visit[] } {
  const next: PendingByKey = { ...pending };
  const visits: Visit[] = [];
  const answered = new Set(answers.flatMap(answer => answer.stops));
  const listed = new Set<string>();

  // Soonest first: a run listed twice at a station (around the Loop) is on its way to the first.
  const sightings = answers.flatMap(answer => answer.sightings).sort((a, b) => a.eta - b.eta);
  for (const sighting of sightings) {
    const key = keyOf(sighting);
    if (listed.has(key)) {
      continue;
    }
    listed.add(key);
    let known: Pending | undefined = next[key];
    if (!known && sighting.eta - now > FOLLOW_FROM_S) {
      continue;
    }
    if (known && isNextPass(known, sighting, now)) {
      const visit = close(known, known.missingSince ?? now);
      if (visit) {
        visits.push(visit);
      }
      known = undefined;
      delete next[key];
      if (sighting.eta - now > FOLLOW_FROM_S) {
        continue;
      }
    }
    next[key] = observe(known, sighting, now);
  }

  for (const [key, known] of Object.entries(pending)) {
    if (listed.has(key)) {
      continue;
    }
    if (!answered.has(known.stop)) {
      // CTA did not answer for this stop. Wait for it, but not for so long that it means nothing.
      if (now - known.seenAt > BLIND_S) {
        delete next[key];
      }
      continue;
    }
    if (known.missingSince === null) {
      if (now - known.seenAt > BLIND_S) {
        delete next[key];
      } else {
        // CTA drops a vehicle from a single answer now and then, so one miss proves nothing.
        next[key] = { ...known, missingSince: now };
      }
      continue;
    }
    const visit = close(known, known.missingSince);
    if (visit) {
      visits.push(visit);
    }
    delete next[key];
  }
  return { pending: next, visits };
}

function keyOf(s: Sighting): string {
  // A bus keeps its trip when dispatch swaps the vehicle; a train has only its run number, and
  // turns round at a terminal with the same one, so the direction tells the two visits apart.
  return s.trip ? `${s.stop}|${s.route}|${s.trip}` : `${s.stop}|${s.route}|${s.dir}|${s.vehicle}`;
}

function isNextPass(known: Pending, sighting: Sighting, now: number): boolean {
  return sighting.eta - known.eta > NEXT_PASS_S && known.eta <= now + ARRIVED_SLACK_S;
}

function observe(known: Pending | undefined, s: Sighting, now: number): Pending {
  const etas = known ? [...known.etas] : HORIZONS_MIN.map(() => null);
  const lead = s.eta - now;
  HORIZONS_MIN.forEach((minutes, index) => {
    const from = minutes * 60;
    if (etas[index] === null && lead <= from && lead > from - HORIZON_WINDOW_S) {
      etas[index] = s.eta;
    }
  });
  return {
    stop: s.stop,
    route: s.route,
    dir: s.dir,
    vehicle: s.vehicle || known?.vehicle || '',
    trip: s.trip,
    dest: s.dest,
    eta: s.eta,
    live: s.live,
    liveSince: known?.liveSince ?? (s.live ? now : null),
    delayed: s.delayed || (known?.delayed ?? false),
    canceled: s.canceled,
    seenAt: now,
    missingSince: null,
    etas
  };
}

/** The finished visit, or null when it ended unseen. `goneAt` is when the stop first left it out. */
function close(known: Pending, goneAt: number): Visit | null {
  if (goneAt - known.seenAt > BLIND_S) {
    return null;
  }
  const outcome = outcomeOf(known, goneAt);
  return {
    stop: known.stop,
    route: known.route,
    dir: known.dir,
    vehicle: known.vehicle,
    trip: known.trip,
    dest: known.dest,
    outcome,
    endedAt: goneAt,
    // It was still coming when last listed and gone by `goneAt`, so it came in between.
    arrivedAt: outcome === 'arrived' ? Math.min(Math.max(known.eta, known.seenAt), goneAt) : null,
    lastEta: known.eta,
    etas: known.etas,
    liveSince: known.liveSince,
    delayed: known.delayed
  };
}

function outcomeOf(known: Pending, goneAt: number): Outcome {
  if (known.canceled) {
    return 'canceled';
  }
  if (!known.live) {
    return 'scheduled';
  }
  return known.eta <= goneAt + ARRIVED_SLACK_S ? 'arrived' : 'vanished';
}
