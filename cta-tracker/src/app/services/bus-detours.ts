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

/** A stop as Bus Tracker v3 `getstops` lists it, with the detours that add or skip it. */
export interface DetourStop {
  stpid: string;
  stpnm: string;
  /** Detour ids that temporarily add this stop. */
  dtradd?: string[];
  /** Detour ids that route buses around this stop. */
  dtrrem?: string[];
}

/** What the screen knows that turns a detour id into words. All optional; each adds detail. */
export interface DetourContext {
  /** The route's name, like "Damen", from `getroutes`. */
  routeName?: string;
  /** The direction being viewed, like "Northbound". */
  direction?: string;
  /** The route's stops in that direction, from `getstops`, in the order CTA lists them. */
  stops?: DetourStop[];
  /** The stop on screen. */
  stopId?: string;
}

/** The stops one detour skips and adds, in the order CTA lists them, from `getstops`' `dtrrem` and `dtradd`. */
export function detourStops(detourId: string, stops: DetourStop[] | undefined): { skipped: string[]; added: string[] } {
  const named = (ids: string[] | undefined) => (ids ?? []).includes(detourId);
  const list = stops ?? [];
  return {
    skipped: list.filter(stop => named(stop.dtrrem)).map(stop => stop.stpnm),
    added: list.filter(stop => named(stop.dtradd)).map(stop => stop.stpnm)
  };
}

/** Severity given to a detour that skips the stop on screen: the rider has to walk somewhere else. */
export const SKIPPED_STOP_SEVERITY = 50;

/**
 * Detours as alerts for the banner. Everything is read from CTA's data: the headline from the
 * route's name and direction (CTA's `desc` is usually an internal code, so it is shown only when it
 * reads as words), and the details from the stops `getstops` marks as skipped or added by this
 * detour's id. A detour that skips the stop on screen says so first and is marked major. One whose
 * text a Customer Alert already carries is left out, so the same reroute is not listed twice.
 */
export function detourAlerts(detours: BusDetour[], route: string, alerts: ServiceAlert[], context: DetourContext = {}): ServiceAlert[] {
  const known = alerts.map(alert => `${alert.headline} ${alert.shortDescription}`.toLowerCase());
  const place = [context.routeName?.trim() || `Route ${route}`, context.direction?.trim().toLowerCase()].filter(Boolean).join(' ');
  return detours
    .filter(detour => {
      const desc = detour.desc.trim().toLowerCase();
      return !desc || !known.some(text => text.includes(desc));
    })
    .map(detour => {
      const { skipped, added } = detourStops(detour.id, context.stops);
      const skipsHere = !!context.stopId && (context.stops ?? []).some(stop =>
        stop.stpid === context.stopId && (stop.dtrrem ?? []).includes(detour.id));
      const desc = detour.desc.trim();
      const summary = [
        skipsHere ? 'Buses skip this stop during the detour.' : '',
        skipped.length ? `Skips ${countOf(skipped.length, 'stop')}.` : '',
        added.length ? `Adds ${countOf(added.length, 'temporary stop')}.` : '',
        !skipped.length && !added.length && !skipsHere ? 'Buses on this route are detoured.' : ''
      ].filter(Boolean).join(' ');
      // The banner shows fullHtml in place of the short description when there is any, so the
      // warning about this stop leads it too.
      const details = [
        skipsHere && (skipped.length || added.length || readsAsWords(desc)) ? '<p><strong>Buses skip this stop during the detour.</strong></p>' : '',
        readsAsWords(desc) ? `<p>${escapeHtml(desc)}</p>` : '',
        skipped.length ? `<p>Skipped stops:</p>${stopList(skipped)}` : '',
        added.length ? `<p>Temporary stops:</p>${stopList(added)}` : ''
      ].join('');
      return {
        id: `detour-${detour.id}`,
        headline: `${capitalize(place)} detour`,
        shortDescription: summary,
        fullHtml: details,
        url: null,
        impact: 'Detour',
        severity: skipsHere ? SKIPPED_STOP_SEVERITY : DETOUR_SEVERITY,
        major: skipsHere,
        start: parseDetourDate(detour.startdt),
        end: parseDetourDate(detour.enddt),
        tbd: !detour.enddt,
        services: [{ type: 'B', id: route, name: `Route ${route}`, backColor: null, textColor: null }]
      };
    });
}

/** CTA's own `desc` is worth showing only when it is words, not an identifier like "050_NB_B594-26REV". */
function readsAsWords(desc: string): boolean {
  return /\s/.test(desc);
}

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function stopList(names: string[]): string {
  return `<ul>${names.map(name => `<li>${escapeHtml(name)}</li>`).join('')}</ul>`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
