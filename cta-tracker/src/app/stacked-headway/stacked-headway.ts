// The model the stacked Headway layout draws, for buses and trains alike: one panel per direction
// (train) or route and direction (bus), stacked top to bottom. Angular-free so the grouping, order
// and wording are unit-tested; StackedHeadwayComponent only draws what this returns.

import type { Prd } from '../busResponse';
import type { BusChange } from '../services/bus-change';
import { formatClockTime } from '../services/arrival-time';
import { ArrivalGroup, TrainArrivalDisplay, directionSortKey } from '../train-arrivals/train-arrival-groups';
import { headwayBefore, minutesAway, snakeLabel } from '../train-arrivals/arrival-visuals';
import { busTripKey } from '../services/timetable';
import { SCHEDULED_NOTE } from '../services/bus-schedule';
import { SwingBaselines, firstShownEpochMs, markedSwing, swingSpoken } from '../services/eta-swing';

/** Bound as `data-status`. `canceled` is a bus CTA has called off: listed, never counted. */
export type HeadwayStatus = 'due' | 'delayed' | 'scheduled' | 'canceled' | '';

export interface HeadwayArrival {
  /** Stable across refreshes, for `track`. */
  id: string;
  /** `'DUE'`, a minute count, or something unreadable (`'--'`, a bus's `'DLY'`). */
  countdown: string;
  /** The device-clock instant, printed as a clock time (11:19 PM); NaN when unknown. */
  arrivalEpochMs: number;
  destNm: string;
  status: HeadwayStatus;
  /** A short mark after the row's time: `DLY`, `SCH`. Empty for none. */
  flag: string;
  /** One sentence for a change the status cannot carry ("Short trip, may end early"), or null. */
  note: string | null;
  /** How far the vehicle still is, already worded; empty when unknown. */
  distance: string;
  /** Where tapping the arrival goes: a router link and its query params. Null for a timetable row, which no vehicle stands behind. */
  link: { commands: readonly unknown[]; queryParams: Record<string, string | number> } | null;
  /** What a screen reader hears. */
  ariaLabel: string;
  /** Set only for a train predicted to reach the rider's chosen destination. */
  destination?: { name: string; epochMs: number; rideMinutes: number };
  /** CTA's trip number: a bus's tatripid or a train's run, to look the trip up in the timetable. */
  trip?: string;
  /** How far it runs from CTA's timetable here ("6 min behind schedule"), when known. */
  schedule?: string;
  /**
   * Set for a timetable departure over an hour away, where a minute count stops meaning anything:
   * the first arrival shows its clock time large with this day under it ("Tomorrow"), and
   * `countdown` holds the short day for the table ("TMRW").
   */
  day?: string;
  /**
   * Whole minutes its time here has moved since the app first showed it, when that is at least the
   * rider's threshold: positive is later, negative sooner.
   */
  swing?: number;
  /** With `swing`: the arrival time first shown, epoch ms, crossed out above the time now. */
  firstShownEpochMs?: number;
}

export interface HeadwayPanelGroup {
  key: string;
  /** The header band's words, as CTA names the direction: "Howard-bound", "Northbound". */
  label: string;
  /** The header's code chip: `DIR_1` for a train direction, `RT_22` for a bus route. */
  code: string;
  /** The ticks' and code chip's colour: the line's, or the artwork's paint for a bus. */
  color: string;
  /** Text on the code chip. */
  textColor: string;
  /** Arrivals still coming, soonest first. The hero, the strip and the Δ column read these. */
  arrivals: HeadwayArrival[];
  /** Arrivals CTA has canceled, listed crossed out after the rest. */
  canceled: HeadwayArrival[];
  /** The bus route or train line, for the timetable. */
  route?: string;
  /** The timetable's line for this panel: how often it runs now, the last one tonight. */
  service?: string | null;
}

// ── Trains ──

/** The same rule every column style uses: a due train is due whatever else the API says. */
export function trainStatus(arrival: TrainArrivalDisplay): HeadwayStatus {
  if (arrival.countdown === 'DUE') {
    return 'due';
  }
  return arrival.isDly === '1' ? 'delayed' : arrival.isSch === '1' ? 'scheduled' : '';
}

/**
 * Stacked order: with a destination picked, the direction whose trains reach it comes first;
 * otherwise CTA's own `trDr` order ('1' then '5'), so a line reads the same way at every station.
 * Stable within a tie, so the order never shuffles on a refresh.
 */
export function stackedTrainOrder(groups: readonly ArrivalGroup[]): ArrivalGroup[] {
  const reachesDestination = (group: ArrivalGroup) => group.arrivals.some(arrival => !!arrival.destination);
  return groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) =>
      Number(reachesDestination(b.group)) - Number(reachesDestination(a.group))
      || directionSortKey(a.group.trDr) - directionSortKey(b.group.trDr)
      || a.index - b.index)
    .map(({ group }) => group);
}

export function trainHeadwayGroups(
  groups: readonly ArrivalGroup[],
  stationId: string,
  textColorFor: (rt: string) => string
): HeadwayPanelGroup[] {
  return stackedTrainOrder(groups).map(group => ({
    key: group.key,
    label: group.directionLabel,
    code: `DIR_${group.trDr}`,
    color: group.arrivals[0]?.lineColor || 'var(--cta-grey)',
    textColor: textColorFor(group.arrivals[0]?.rt ?? ''),
    arrivals: group.arrivals.map(arrival => trainArrival(group, arrival, stationId)),
    canceled: [],
    route: group.arrivals[0]?.rt ?? ''
  }));
}

function trainArrival(group: ArrivalGroup, arrival: TrainArrivalDisplay, stationId: string): HeadwayArrival {
  const status = trainStatus(arrival);
  const note = arrival.isFlt === '1' ? 'Tracking fault, may not be running'
    : arrival.isSch === '1' ? SCHEDULED_NOTE
    : null;
  return {
    id: `${arrival.rn}:${arrival.stpId}`,
    trip: arrival.rn,
    countdown: arrival.countdown,
    arrivalEpochMs: arrival.arrivalEpochMs,
    destNm: arrival.destNm,
    status,
    flag: arrival.isDly === '1' ? 'DLY' : arrival.isSch === '1' ? 'SCH' : '',
    note,
    distance: arrival.distance,
    link: { commands: ['/train-follow', arrival.rn], queryParams: { from: stationId, rt: arrival.rt } },
    ariaLabel: spoken(group.directionLabel, arrival.countdown, arrival.destNm, status, arrival.destination, arrival.isSch === '1'),
    ...(arrival.destination && { destination: arrival.destination })
  };
}

// ── Buses ──

/** What the bus arrivals screen hands over: a prediction with its countdown already decayed. */
export interface BusHeadwayInput extends Prd {
  arrivalEpochMs: number;
  distance: string;
  change: BusChange | null;
  /** Set only for a bus predicted to reach the rider's chosen destination stop. */
  destination?: { name: string; epochMs: number; rideMinutes: number };
}

export function busStatus(bus: BusHeadwayInput): HeadwayStatus {
  if (bus.change?.kind === 'canceled') {
    return 'canceled';
  }
  if (bus.prdctdn === 'DUE') {
    return 'due';
  }
  return bus.change?.kind === 'delayed' || bus.dly ? 'delayed' : '';
}

/**
 * One panel per route and direction. With a destination picked, the panels whose buses reach it
 * come first, the same rule as the trains' Stacked order; otherwise, and within that, by direction
 * (`rtdir`) and then route, numbers in number order. A stop usually has one direction, but a shared
 * stop can serve several routes. Canceled buses stay in their panel, after the rest.
 */
export function busHeadwayGroups(
  buses: readonly BusHeadwayInput[],
  stopId: number | string,
  paint: string,
  paintText: string
): HeadwayPanelGroup[] {
  const panels = new Map<string, HeadwayPanelGroup>();
  for (const bus of buses) {
    const key = `${bus.rt}_${bus.rtdir}`;
    let panel = panels.get(key);
    if (!panel) {
      panel = {
        key,
        label: bus.rtdir || `Route ${bus.rt}`,
        code: `RT_${bus.rt}`,
        color: paint,
        textColor: paintText,
        arrivals: [],
        canceled: [],
        route: bus.rt
      };
      panels.set(key, panel);
    }
    const arrival = busArrival(bus, stopId);
    (arrival.status === 'canceled' ? panel.canceled : panel.arrivals).push(arrival);
  }
  const collator = new Intl.Collator('en', { numeric: true });
  const reachesDestination = (panel: HeadwayPanelGroup) => panel.arrivals.some(arrival => !!arrival.destination);
  return [...panels.values()].sort((a, b) => {
    const [aRoute, ...aDir] = a.key.split('_');
    const [bRoute, ...bDir] = b.key.split('_');
    return Number(reachesDestination(b)) - Number(reachesDestination(a))
      || collator.compare(aDir.join('_'), bDir.join('_')) || collator.compare(aRoute, bRoute);
  });
}

function busArrival(bus: BusHeadwayInput, stopId: number | string): HeadwayArrival {
  const status = busStatus(bus);
  const label = bus.rtdir ? `Route ${bus.rt} ${bus.rtdir}` : `Route ${bus.rt}`;
  return {
    id: `${bus.vid}:${bus.tatripid}`,
    trip: busTripKey(bus),
    countdown: bus.prdctdn,
    arrivalEpochMs: bus.arrivalEpochMs,
    destNm: bus.des,
    status,
    flag: status === 'delayed' ? 'DLY' : '',
    // Canceled and delayed already show as the row's status; the rest need their words.
    note: bus.change && bus.change.kind !== 'canceled' && bus.change.kind !== 'delayed' ? bus.change.label : null,
    distance: bus.distance,
    // The route, direction and destination ride along so the follow screen can name the bus, and
    // look it up at nearby stops, even when CTA stops answering for it by number.
    link: { commands: ['/follow', bus.vid], queryParams: { from: stopId, rt: bus.rt, dir: bus.rtdir, des: bus.des } },
    ariaLabel: spoken(label, bus.prdctdn, bus.des, status, status === 'canceled' ? undefined : bus.destination),
    // A canceled bus reaches nothing, whatever CTA still predicts for it.
    ...(bus.destination && status !== 'canceled' && { destination: bus.destination })
  };
}

// ── The timetable ──

/**
 * Adds what CTA's timetable says to the panels: a line per panel (how often, the last one tonight)
 * and, per arrival, how far it runs from schedule. Returns the same panels when there is nothing.
 */
export function withTimetable(
  groups: readonly HeadwayPanelGroup[],
  serviceFor: (group: HeadwayPanelGroup) => string | null,
  scheduleFor: (arrival: HeadwayArrival) => string | null
): HeadwayPanelGroup[] {
  const arrival = (a: HeadwayArrival): HeadwayArrival => {
    const schedule = a.status === 'canceled' || a.status === 'scheduled' ? null : scheduleFor(a);
    return schedule ? { ...a, schedule } : a;
  };
  return groups.map(group => ({
    ...group,
    service: serviceFor(group),
    arrivals: group.arrivals.map(arrival)
  }));
}

// ── Arrival times that moved ──

/**
 * Marks each arrival whose time at this stop has moved by `threshold` minutes or more since the app
 * first showed it (see services/eta-swing.ts), and says so to a screen reader. Canceled buses are
 * never marked. Returns the same panels when nothing is marked.
 */
export function withSwings(
  groups: readonly HeadwayPanelGroup[],
  baselines: SwingBaselines,
  stopKey: string,
  threshold: number
): HeadwayPanelGroup[] {
  const arrival = (a: HeadwayArrival): HeadwayArrival => {
    const swing = markedSwing(baselines, stopKey, a, threshold);
    const first = swing === null ? null : firstShownEpochMs(baselines, stopKey, a.id);
    return swing === null ? a : {
      ...a, swing, ariaLabel: `${a.ariaLabel}, ${swingSpoken(swing)}`,
      ...(first !== null && { firstShownEpochMs: first })
    };
  };
  return groups.map(group => ({ ...group, arrivals: group.arrivals.map(arrival) }));
}

// ── Wording ──

function spoken(
  label: string,
  countdown: string,
  destination: string,
  status: HeadwayStatus,
  reaches?: { name: string; epochMs: number },
  notLive = false
): string {
  const minutes = minutesAway(countdown);
  const when = status === 'canceled' ? 'canceled'
    : countdown === 'DUE' ? 'due now'
    : minutes === null ? 'time unknown'
    : `${minutes} min`;
  const extra = (status === 'delayed' ? ', delayed' : '')
    + (status === 'scheduled' || notLive ? ', scheduled' : '');
  const arrives = reaches ? `, reaches ${reaches.name} at ${formatClockTime(reaches.epochMs)}` : '';
  return `${label}: ${when} to ${destination}${extra}${arrives}`;
}

/** Two digits, the way a countdown clock shows it: `T– 04`. */
export function countdownDigits(countdown: string): string {
  const minutes = minutesAway(countdown);
  return minutes === null ? '--' : String(minutes).padStart(2, '0');
}

/** How far the first arrival is, shown under its arrival time; empty when hidden or unknown. */
export function heroDistance(arrival: HeadwayArrival, showDistance: boolean): string {
  return showDistance ? arrival.distance : '';
}

/**
 * The big figure on an arrival's left: the minutes (two digits on the first arrival, as a countdown
 * clock shows them), or, for a timetable departure hours away, its day. `unit` says whether "min"
 * goes under it: not under a day, and not under something CTA sent that is not a count ("DLY").
 */
export function arrivalFigure(arrival: HeadwayArrival, first: boolean): { value: string; unit: boolean } {
  if (arrival.day) {
    return { value: first ? arrival.day : arrival.countdown, unit: false };
  }
  const minutes = minutesAway(arrival.countdown);
  if (minutes === null) {
    return { value: arrival.countdown, unit: false };
  }
  if (arrival.countdown === 'DUE' && !first) {
    return { value: 'DUE', unit: false };
  }
  return { value: first ? countdownDigits(arrival.countdown) : String(minutes), unit: true };
}

/**
 * Why an arrival may not come as shown, in one sentence: how far it runs from CTA's timetable and
 * what dispatch changed. "Scheduled time, not live" is left out only while the [ SCHEDULED ] tag is
 * showing it; a scheduled train that is due (tagged ARRIVING) or delayed keeps it, or nothing on the
 * row would say CTA is not tracking it live. Empty when there is nothing to say.
 */
export function arrivalReason(arrival: HeadwayArrival): string {
  const tagSaysIt = arrival.note === SCHEDULED_NOTE && arrival.status === 'scheduled';
  const parts = [arrival.schedule ?? '', tagSaysIt ? '' : arrival.note ?? '']
    .map(part => part.trim().replace(/\.$/, ''))
    .filter(Boolean);
  return parts.length ? `${parts.join('. ')}.` : '';
}

/** The first arrival's last line: how far away it is and how long the ride to the destination takes. */
export function heroMeta(arrival: HeadwayArrival, showDistance: boolean): string {
  const distance = heroDistance(arrival, showDistance);
  return [
    distance ? `${distance} away` : '',
    arrival.destination ? `${arrival.destination.rideMinutes} min ride` : ''
  ].filter(Boolean).join(', ');
}

/**
 * Where a panel's arrivals normally go, so one going somewhere else can be marked: the terminal the
 * header names ("Forest Park-bound" is Forest Park), else the one most of them share. Null when no
 * destination stands out, in which case none is marked.
 */
export function usualDestination(label: string, arrivals: readonly { destNm: string }[]): string | null {
  const counts = new Map<string, number>();
  for (const { destNm } of arrivals) {
    counts.set(destNm, (counts.get(destNm) ?? 0) + 1);
  }
  const named = label.toLowerCase();
  for (const destNm of counts.keys()) {
    if (destNm && named.startsWith(destNm.toLowerCase())) {
      return destNm;
    }
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0 || (ranked.length > 1 && ranked[0][1] === ranked[1][1])) {
    return null;
  }
  return ranked[0][0];
}

/** The Δ column for `later[index]`: minutes after the arrival before it, or null. */
export function gapBeforeLater(arrivals: readonly HeadwayArrival[], index: number): number | null {
  return headwayBefore(arrivals, index + 1);
}

/** `Howard-bound` → `HOWARD_BOUND` split at its underscores, so the header can break after each. */
export function labelParts(label: string): string[] {
  return snakeLabel(label).split('_');
}
