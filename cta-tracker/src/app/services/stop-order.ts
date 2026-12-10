// How the Stops and train Stations lists are ordered: along the route, or by name, either way round.
//
// Train lines come in route order already (the line's stations from the timetable). Bus Tracker's
// stop list comes sorted by name, so a bus direction's route order is taken from its patterns
// (getpatterns), which list every stop in the order a bus serves it. Patterns are merged, so a stop
// only short turns or a branch serve still gets a place; a stop no pattern lists keeps its place
// after the rest.
//
// Angular-free and unit-tested.

import { BusPattern, PatternsResponse, stopsOf } from './bus-follow-fallback';

/** The one choice both lists share, saved as JSON. */
export const STOP_LIST_ORDER_KEY = 'stop-list-order';

export type StopOrderBy = 'route' | 'name';

export interface StopOrder {
  by: StopOrderBy;
  reversed: boolean;
}

export const DEFAULT_STOP_ORDER: StopOrder = { by: 'route', reversed: false };

/** A saved choice, or the default for anything missing or unreadable. */
export function parseStopOrder(saved: string | null | undefined): StopOrder {
  if (!saved) {
    return DEFAULT_STOP_ORDER;
  }
  try {
    const value = JSON.parse(saved) as Partial<StopOrder>;
    return {
      by: value?.by === 'name' ? 'name' : 'route',
      reversed: value?.reversed === true
    };
  } catch {
    return DEFAULT_STOP_ORDER;
  }
}

const collator = new Intl.Collator('en-US', { numeric: true, sensitivity: 'base' });

/** Names in reading order, numbers by value: 18th before 35th/Archer before 111th. */
export function compareNames(a: string, b: string): number {
  return collator.compare(a, b);
}

/**
 * The items in the chosen order. `routeOrder` is the route's stop ids in order; without it the
 * items' own order is taken as the route's. Items the route order does not list stay after the rest,
 * in their own order. Reversing flips the whole list, so the route runs the other way and names run
 * Z to A.
 */
export function sortStops<T>(
  items: readonly T[],
  order: StopOrder,
  idOf: (item: T) => string,
  nameOf: (item: T) => string,
  routeOrder?: readonly string[] | null
): T[] {
  let sorted: T[];
  if (order.by === 'name') {
    sorted = items
      .map((item, index) => ({ item, index }))
      .sort((a, b) => compareNames(nameOf(a.item), nameOf(b.item)) || a.index - b.index)
      .map(entry => entry.item);
  } else if (routeOrder?.length) {
    const at = new Map<string, number>();
    routeOrder.forEach((id, index) => {
      if (!at.has(id)) {
        at.set(id, index);
      }
    });
    const unlisted = routeOrder.length;
    sorted = items
      .map((item, index) => ({ item, index, at: at.get(idOf(item)) ?? unlisted }))
      .sort((a, b) => a.at - b.at || a.index - b.index)
      .map(entry => entry.item);
  } else {
    sorted = [...items];
  }
  return order.reversed ? sorted.reverse() : sorted;
}

/**
 * A bus direction's stops in the order buses serve them, from every regular pattern in that
 * direction (detour patterns left out). The longest pattern is the start; a stop another pattern
 * adds goes just before the stop where that pattern rejoins, at the start when it comes before
 * every known stop, and at the end when it runs past the last one (or off on a branch).
 */
export function busRouteOrder(response: PatternsResponse | null | undefined, direction: string): string[] {
  const wanted = direction.trim().toLowerCase();
  const runs = (response?.ptr ?? [])
    .filter((pattern: BusPattern) => !pattern.dtrid && (pattern.rtdir ?? '').trim().toLowerCase() === wanted)
    .map(pattern => stopsOf(pattern).map(stop => stop.stpid))
    .filter(run => run.length > 0)
    .sort((a, b) => b.length - a.length);
  if (!runs.length) {
    return [];
  }
  const line = [...runs[0]];
  for (const run of runs.slice(1)) {
    mergeRun(line, run);
  }
  return line;
}

/** Adds a run's missing stops to the line, in place, by where the run joins it. */
export function mergeRun(line: string[], run: readonly string[]): void {
  let joined = false;
  let pending: string[] = [];
  for (const id of run) {
    const at = line.indexOf(id);
    if (at < 0) {
      pending.push(id);
      continue;
    }
    if (pending.length) {
      line.splice(joined ? at : 0, 0, ...pending);
      pending = [];
    }
    joined = true;
  }
  if (pending.length) {
    line.push(...pending);
  }
}
