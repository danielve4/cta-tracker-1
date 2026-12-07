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
