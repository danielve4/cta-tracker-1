// What the bus Stops list says under a stop's name, beyond the name itself. All of it is read from
// Bus Tracker v3's data, nothing is written for a particular route:
//
// - Detours: `getstops` marks each stop with the ids of the detours that skip it (`dtrrem`) or add
//   it (`dtradd`). Only detours in force count, so a stale id from a saved list never shows.
// - Same name: CTA lists some corners twice ("Damen & Roosevelt" on both sides of the street). Those
//   get their stop number, which is printed on the sign at the stop, and, when there are exactly
//   two, which one lies further along each compass direction, from their coordinates.

import { BusDetour, parseDetourDate } from './bus-detours';

export interface ListedStop {
  stpid: string;
  stpnm: string;
  lat?: number;
  lon?: number;
  dtradd?: string[];
  dtrrem?: string[];
}

export interface StopNote {
  /** "Buses skip this stop during a detour, until Dec 19", or null. */
  detour: string | null;
  /** True when buses skip the stop, so the list can set it apart. */
  skipped: boolean;
  /** "Stop 8901, the south one", for stops that share a name; or null. */
  tellApart: string | null;
}

/**
 * One note per stop id, for the stops in `stops`. `liveStops` is the live `getstops` answer, read
 * for the detour marks (the saved list may be a day old); when it is missing, `stops` is read.
 */
export function stopListNotes(
  stops: ListedStop[],
  detours: BusDetour[],
  liveStops?: ListedStop[]
): Map<string, StopNote> {
  const inForce = new Map(detours.map(detour => [detour.id, detour]));
  const marks = new Map((liveStops ?? stops).map(stop => [stop.stpid, stop]));
  const apart = tellApart(stops);
  const notes = new Map<string, StopNote>();
  for (const stop of stops) {
    const marked = marks.get(stop.stpid) ?? stop;
    const skippedBy = (marked.dtrrem ?? []).map(id => inForce.get(id)).filter(isDetour);
    const addedBy = (marked.dtradd ?? []).map(id => inForce.get(id)).filter(isDetour);
    const detour = skippedBy.length
      ? `Buses skip this stop during a detour${until(skippedBy)}`
      : addedBy.length
        ? `Temporary stop during a detour${until(addedBy)}`
        : null;
    notes.set(stop.stpid, { detour, skipped: skippedBy.length > 0, tellApart: apart.get(stop.stpid) ?? null });
  }
  return notes;
}

function isDetour(detour: BusDetour | undefined): detour is BusDetour {
  return !!detour;
}

/** ", until Dec 19" from the latest end among the detours, or nothing if any has no end. */
function until(detours: BusDetour[]): string {
  const ends = detours.map(detour => parseDetourDate(detour.enddt));
  if (ends.some(end => !end)) {
    return '';
  }
  const last = new Date(Math.max(...ends.map(end => end!.getTime())));
  return `, until ${last.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/** Stop number for stops sharing a name, and for a pair, which side each is on. */
function tellApart(stops: ListedStop[]): Map<string, string> {
  const byName = new Map<string, ListedStop[]>();
  for (const stop of stops) {
    const key = stop.stpnm.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), stop]);
  }
  const labels = new Map<string, string>();
  for (const group of byName.values()) {
    if (group.length < 2) {
      continue;
    }
    const sides = group.length === 2 ? compassSides(group[0], group[1]) : null;
    group.forEach((stop, i) => {
      labels.set(stop.stpid, sides ? `Stop ${stop.stpid}, the ${sides[i]} one` : `Stop ${stop.stpid}`);
    });
  }
  return labels;
}

/**
 * Which of two stops is north or south of the other (or east or west), along whichever axis they
 * are further apart on; null when either has no position or they sit on the same spot.
 */
export function compassSides(a: ListedStop, b: ListedStop): [string, string] | null {
  if (![a.lat, a.lon, b.lat, b.lon].every(value => typeof value === 'number' && isFinite(value))) {
    return null;
  }
  const north = b.lat! - a.lat!;
  // A degree of longitude is shorter than a degree of latitude away from the equator.
  const east = (b.lon! - a.lon!) * Math.cos((a.lat! * Math.PI) / 180);
  if (north === 0 && east === 0) {
    return null;
  }
  if (Math.abs(north) >= Math.abs(east)) {
    return north > 0 ? ['south', 'north'] : ['north', 'south'];
  }
  return east > 0 ? ['west', 'east'] : ['east', 'west'];
}
