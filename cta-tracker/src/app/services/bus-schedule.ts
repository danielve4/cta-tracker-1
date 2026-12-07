// A bus stop's timetable, for when Bus Tracker has nothing live there: no bus is being tracked
// toward the stop yet (early morning, a long headway, a route that has not started), so CTA answers
// "No arrival times". The app then asks the proxy's /busschedule, which reads the departures the
// scheduled GTFS refresh saved for each stop, and shows them as scheduled, never as live.
// Angular-free so the wording, order and countdowns are unit-tested.

import { countdownLabel, formatClockTime } from './arrival-time';
import type { HeadwayArrival, HeadwayPanelGroup } from '../stacked-headway/stacked-headway';

/** One scheduled departure, as the function sends it. `at` is an absolute instant in epoch ms. */
export interface ScheduledBusDeparture {
  rt: string;
  /** Bus Tracker's direction name, "Southbound", so a panel reads like the live ones. */
  rtdir: string;
  /** The trip's headsign. */
  des: string;
  at: number;
}

export interface BusScheduleResponse {
  stopId: string;
  /** False when the saved timetable has no such stop. */
  known: boolean;
  departures: ScheduledBusDeparture[];
}

/** What every scheduled row says, so it can never pass for a tracked bus. */
export const SCHEDULED_NOTE = 'Scheduled time, not live';

/** A departure this long gone is dropped, even before the next fetch replaces the list. */
const PASSED_GRACE_MS = 60_000;

/**
 * The departures still to come, soonest first. Anything malformed is dropped rather than shown,
 * since a wrong scheduled time is worse than none.
 */
export function upcomingDepartures(response: BusScheduleResponse | null | undefined, nowMs: number): ScheduledBusDeparture[] {
  if (!response?.known || !Array.isArray(response.departures)) {
    return [];
  }
  return response.departures
    .filter(d => typeof d?.rt === 'string' && d.rt && Number.isFinite(d.at) && d.at >= nowMs - PASSED_GRACE_MS)
    .sort((a, b) => a.at - b.at);
}

/**
 * One panel per route and direction, ordered like the live ones (direction, then route, numbers in
 * number order). Every row is `scheduled`, so the panels draw it in pencil and say so in words; a
 * row links nowhere, since no bus is being tracked for it.
 */
export function scheduledHeadwayGroups(
  departures: readonly ScheduledBusDeparture[],
  nowMs: number,
  paint: string,
  paintText: string
): HeadwayPanelGroup[] {
  const panels = new Map<string, HeadwayPanelGroup>();
  for (const departure of departures) {
    const key = `${departure.rt}_${departure.rtdir}`;
    let panel = panels.get(key);
    if (!panel) {
      panel = {
        key,
        label: departure.rtdir || `Route ${departure.rt}`,
        code: `RT_${departure.rt}`,
        color: paint,
        textColor: paintText,
        arrivals: [],
        canceled: []
      };
      panels.set(key, panel);
    }
    panel.arrivals.push(scheduledArrival(departure, nowMs));
  }
  const collator = new Intl.Collator('en', { numeric: true });
  return [...panels.values()].sort((a, b) => {
    const [aRoute, ...aDir] = a.key.split('_');
    const [bRoute, ...bDir] = b.key.split('_');
    return collator.compare(aDir.join('_'), bDir.join('_')) || collator.compare(aRoute, bRoute);
  });
}

function scheduledArrival(departure: ScheduledBusDeparture, nowMs: number): HeadwayArrival {
  const countdown = countdownLabel(departure.at - nowMs);
  const label = departure.rtdir ? `Route ${departure.rt} ${departure.rtdir}` : `Route ${departure.rt}`;
  const destination = departure.des || label;
  const when = countdown === 'DUE' ? 'due now' : `${countdown} min`;
  return {
    id: `${departure.rt}:${departure.rtdir}:${departure.at}`,
    countdown,
    arrivalEpochMs: departure.at,
    destNm: destination,
    status: 'scheduled',
    flag: 'SCH',
    note: SCHEDULED_NOTE,
    distance: '',
    link: null,
    ariaLabel: `${label}: ${when} to ${destination}, scheduled at ${formatClockTime(departure.at)}, not tracked live`
  };
}
