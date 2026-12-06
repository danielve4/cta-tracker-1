// Bus Tracker v3 `getdetours`: the detours CTA's dispatchers have put on a route right now. These
// are the live reroutes buses are actually running, which Customer Alerts may describe late or not
// at all, so the arrivals screen shows them alongside the route's alerts, in the same style.
//
// CTA lists canceled and recently ended detours too (st 0, or an end time in the past); riders only
// see the ones in force.

import { ServiceAlert } from './alerts/alert-model';

export interface BusDetour {
  id: string;
  ver?: number;
  /** 1 active, 0 canceled. */
  st: number | string;
  desc: string;
  rtdirs?: { rt: string; dir: string }[];
  /** Chicago wall-clock, "20180404 08:45". */
  startdt?: string;
  enddt?: string;
}

export interface BusDetoursResponse {
  dtrs?: BusDetour[];
  error?: { msg: string }[];
}

/** Severity given to a detour: above CTA's "note" cutoff, so it reads as a service problem. */
export const DETOUR_SEVERITY = 30;

/** The detours in force on this route (and direction, when one is given) at `now`. */
export function activeDetours(response: BusDetoursResponse | undefined, route: string, direction: string, now: Date): BusDetour[] {
  const dir = direction.toLowerCase();
  return (response?.dtrs ?? []).filter(detour => {
    if (Number(detour.st) !== 1) {
      return false;
    }
    const start = parseDetourDate(detour.startdt);
    const end = parseDetourDate(detour.enddt);
    if ((start && start > now) || (end && end <= now)) {
      return false;
    }
    const legs = detour.rtdirs ?? [];
    // A detour that names no route at all came back for the route asked for.
    return legs.length === 0 || legs.some(leg => leg.rt === route && (!dir || leg.dir.toLowerCase() === dir));
  });
}

/**
 * Detours as alerts for the banner. One whose text a Customer Alert already carries is left out,
 * so the same reroute is not listed twice.
 */
export function detourAlerts(detours: BusDetour[], route: string, alerts: ServiceAlert[]): ServiceAlert[] {
  const known = alerts.map(alert => `${alert.headline} ${alert.shortDescription}`.toLowerCase());
  return detours
    .filter(detour => {
      const desc = detour.desc.trim().toLowerCase();
      return desc && !known.some(text => text.includes(desc));
    })
    .map(detour => ({
      id: `detour-${detour.id}`,
      headline: detour.desc.trim(),
      shortDescription: 'Buses on this route are detoured.',
      fullHtml: '',
      url: null,
      impact: 'Detour',
      severity: DETOUR_SEVERITY,
      major: false,
      start: parseDetourDate(detour.startdt),
      end: parseDetourDate(detour.enddt),
      tbd: !detour.enddt,
      services: [{ type: 'B', id: route, name: `Route ${route}`, backColor: null, textColor: null }]
    }));
}

/** "20180404 08:45" (Chicago wall-clock) as a local Date, or null. */
export function parseDetourDate(value: string | undefined): Date | null {
  const match = value?.match(/^(\d{4})(\d{2})(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) {
    return null;
  }
  const [, y, mo, d, h, mi, s = '0'] = match;
  return new Date(+y, +mo - 1, +d, +h, +mi, +s);
}
