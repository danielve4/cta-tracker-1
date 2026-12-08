// The stops along one leg of a trip, for the builder: where a bus rider can get off, listed in the
// order the bus reaches them, and how many stops a picked ride passes. Bus order comes from CTA's
// patterns (getpatterns), since getstops lists a direction's stops by name; a train line's order is
// the line's own stop sequence. Angular-free so it is unit-tested.

import type { PatternsResponse } from '../bus-follow-fallback';
import { patternStops } from '../bus-follow-fallback';
import type { DestinationOption } from '../destination-search';

export interface LegStops {
  /** Where the rider can get off, nearest first. */
  options: DestinationOption[];
  /** True when the order is the route's own, so a count of stops between two of them means something. */
  inOrder: boolean;
}

/**
 * The stops a bus reaches after `boardId`, in route order, from the direction's pattern that serves
 * it. When no pattern is known yet (or none serves the stop), `fallback` is used as it comes: every
 * stop in the direction, by name, with the boarding stop left out.
 */
export function busStopsAhead(
  patterns: PatternsResponse | null | undefined,
  direction: string,
  boardId: string,
  fallback: DestinationOption[]
): LegStops {
  const stops = patternStops(patterns, direction, boardId);
  const at = stops.findIndex(stop => stop.stpid === boardId);
  if (at < 0 || at === stops.length - 1) {
    return { options: fallback, inOrder: false };
  }
  return {
    options: stops.slice(at + 1).map(stop => ({ id: stop.stpid, name: stop.stpnm })),
    inOrder: true
  };
}

/** How many stops a ride from `boardId` to `alightId` reaches, the last included; null when unknown. */
export function stopsRidden(
  sequence: readonly string[] | undefined,
  boardId: string,
  alightId: string
): number | null {
  const ids = sequence ?? [];
  let best: number | null = null;
  ids.forEach((from, i) => {
    if (from !== boardId) {
      return;
    }
    ids.forEach((to, j) => {
      if (to === alightId && i !== j) {
        const span = Math.abs(j - i);
        best = best === null ? span : Math.min(best, span);
      }
    });
  });
  return best;
}

/**
 * The stops a bus makes between `boardId` and `alightId`, neither included, in route order. Null when
 * no pattern for the direction has both in that order, so nothing is drawn rather than a guess.
 */
export function busStopsBetween(
  patterns: PatternsResponse | null | undefined,
  direction: string,
  boardId: string,
  alightId: string
): string[] | null {
  const stops = patternStops(patterns, direction, boardId);
  const from = stops.findIndex(stop => stop.stpid === boardId);
  const to = stops.findIndex((stop, i) => i > from && stop.stpid === alightId);
  return from < 0 || to < 0 ? null : stops.slice(from + 1, to).map(stop => stop.stpnm);
}

/**
 * The stations a train makes between `boardId` and `alightId`, neither included, in the order it
 * reaches them, from the line's stop sequence (either way along it). A Loop line lists some stations
 * twice, so the shortest span between the two is the one ridden. Null when either is not on the line.
 */
export function trainStopsBetween(
  sequence: readonly string[] | undefined,
  nameOf: (id: string) => string,
  boardId: string,
  alightId: string
): string[] | null {
  const ids = sequence ?? [];
  let i = -1;
  let j = -1;
  for (let a = 0; a < ids.length; a++) {
    for (let b = 0; b < ids.length; b++) {
      if (ids[a] === boardId && ids[b] === alightId && a !== b && (i < 0 || Math.abs(b - a) < Math.abs(j - i))) {
        i = a;
        j = b;
      }
    }
  }
  if (i < 0) {
    return null;
  }
  const between = i < j ? ids.slice(i + 1, j) : ids.slice(j + 1, i).reverse();
  return between.map(nameOf);
}

/** Closest that two marks on a ride's line may sit, in CSS pixels, before the middle gives way to an ellipsis. */
export const PIP_SPACING_PX = 15;

/** One mark on a ride's line: a stop on the way, or an ellipsis standing in for `count` of them. */
export type RidePip =
  | { kind: 'stop'; name: string; at: number }
  | { kind: 'more'; count: number; at: number };

export interface RidePips {
  pips: RidePip[];
  /** Where each stop on the way sits, 0 to 1 down the ride; a hidden one sits at the ellipsis. */
  positions: number[];
}

/** How many marks a ride's line of `heightPx` holds, keeping clear of the rings at either end. */
export function pipsThatFit(heightPx: number): number {
  return Number.isFinite(heightPx) && heightPx > 0 ? Math.max(0, Math.floor(heightPx / PIP_SPACING_PX) - 1) : 0;
}

/**
 * The stops on the way, laid out on a ride's line that holds `fit` marks: every one, evenly spaced,
 * when they fit; otherwise the first few and the last few with an ellipsis between them. A line too
 * short for even one stop each side of an ellipsis shows the ellipsis alone.
 */
export function ridePips(names: readonly string[], fit: number): RidePips {
  const n = names.length;
  if (!n || fit < 1) {
    return { pips: [], positions: names.map(() => 0.5) };
  }
  const at = (k: number, marks: number) => (k + 1) / (marks + 1);
  if (n <= fit) {
    const pips = names.map((name, k): RidePip => ({ kind: 'stop', name, at: at(k, n) }));
    return { pips, positions: pips.map(pip => pip.at) };
  }
  const shown = fit >= 3 ? fit - 1 : 0;
  const head = Math.ceil(shown / 2);
  const tail = Math.floor(shown / 2);
  const marks = head + 1 + tail;
  const moreAt = at(head, marks);
  const pips: RidePip[] = [];
  const positions: number[] = [];
  names.forEach((name, k) => {
    if (k < head) {
      positions.push(at(k, marks));
      pips.push({ kind: 'stop', name, at: at(k, marks) });
    } else if (k >= n - tail) {
      const position = at(head + 1 + k - (n - tail), marks);
      positions.push(position);
      pips.push({ kind: 'stop', name, at: position });
    } else {
      positions.push(moreAt);
      if (k === head) {
        pips.push({ kind: 'more', count: n - head - tail, at: moreAt });
      }
    }
  });
  return { pips, positions };
}

/**
 * Where the rider's marker sits on a ride drawn with stops on the way: by time (`timeFraction`), but
 * held between the stop the vehicle last passed and the one it heads to next, so it never sits past a
 * stop it has not reached. `stopsLeft` counts the stop the rider gets off at; null leaves it to time.
 */
export function markerOnPips(positions: readonly number[], stopsLeft: number | null, timeFraction: number): number {
  if (stopsLeft === null || !Number.isFinite(stopsLeft)) {
    return timeFraction;
  }
  const n = positions.length;
  const next = Math.min(n, Math.max(0, n + 1 - stopsLeft));
  const lo = next === 0 ? 0 : positions[next - 1];
  const hi = next === n ? 1 : positions[next];
  return Math.min(hi, Math.max(lo, timeFraction));
}

/** A station's name as CTA's headsigns spell it, folded so "O’Hare" and "O'Hare" compare equal. */
function foldName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Whether a train signed for `headsign` passes `alightId` on its way from `boardId`: the headsign's
 * station lies past the alight station along the line's stop sequence, or is it. This is what lets a
 * train that has not left its terminal yet be listed before CTA times it anywhere further along.
 * False when the headsign names no station on the line (such as "Loop"), so nothing is guessed.
 */
export function trainHeadsPast(
  sequence: readonly string[] | undefined,
  nameOf: (id: string) => string,
  boardId: string,
  alightId: string,
  headsign: string
): boolean {
  const ids = sequence ?? [];
  const wanted = foldName(headsign);
  if (!wanted) {
    return false;
  }
  const isHeadsign = (id: string) => {
    const name = foldName(nameOf(id));
    return !!name && (name === wanted || (wanted.length >= 4 && name.startsWith(wanted)));
  };
  for (let b = 0; b < ids.length; b++) {
    if (ids[b] !== boardId) {
      continue;
    }
    for (let a = 0; a < ids.length; a++) {
      if (ids[a] !== alightId || a === b) {
        continue;
      }
      for (let d = 0; d < ids.length; d++) {
        const past = b < a ? a <= d : d <= a;
        if (past && isHeadsign(ids[d])) {
          return true;
        }
      }
    }
  }
  return false;
}
