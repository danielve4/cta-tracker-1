/**
 * What Bus Tracker v3's `dyn` and `flagstop` fields mean for a rider at the stop.
 *
 * `dyn` is CTA's "dynamic action type": a change dispatch made to the trip after the schedule was
 * published (a cancellation, an express run, a short turn). The values come from the Bus Tracker
 * API guide's Dynamic Action Types table. Values that change nothing for a rider (0 none,
 * 2 reassigned, 6 stops affected, 8 new trip, 13 added stop, 19 stops affected new) and
 * 12 "delayed cancel", which CTA says not to show yet, read as no change.
 */

export type BusChangeKind = 'canceled' | 'drop-off-only' | 'short-trip' | 'shifted' | 'delayed';

export interface BusChange {
  kind: BusChangeKind;
  /** The note under the arrival, in the rider's words. */
  label: string;
}

/** The fields this reads, so a prediction from any screen can be passed as it is. */
export interface BusChangeFields {
  dyn?: number;
  flagstop?: number;
  dly?: boolean | string;
}

const CANCELED = new Set([1, 18]);
const EXPRESSED = 4;
const SHIFTED = 3;
const PARTIAL_TRIP = new Set([9, 10]);
const UNKNOWN_DELAY = new Set([14, 15]);
/** CTA: "Predictions for it should not be shown to the public." */
const INVALIDATED = new Set([16, 17]);
/** flagstop 2: ONLY_DISCHARGE, a flag stop for drop-off only. */
const DISCHARGE_ONLY = 2;

/** True when CTA says this prediction should not be shown at all. */
export function isHiddenPrediction(prd: BusChangeFields): boolean {
  return INVALIDATED.has(Number(prd.dyn));
}

/** True when this bus will not come, so it should not count as the next arrival. */
export function isCanceled(prd: BusChangeFields): boolean {
  return CANCELED.has(Number(prd.dyn));
}

/**
 * The one change worth telling the rider about, most serious first, or null when the bus runs
 * as scheduled. A canceled bus is never also called delayed.
 */
export function busChange(prd: BusChangeFields): BusChange | null {
  const dyn = Number(prd.dyn);
  if (CANCELED.has(dyn)) {
    return { kind: 'canceled', label: 'Canceled' };
  }
  if (dyn === EXPRESSED || Number(prd.flagstop) === DISCHARGE_ONLY) {
    return { kind: 'drop-off-only', label: "Drop-off only, won't pick up" };
  }
  if (PARTIAL_TRIP.has(dyn)) {
    return { kind: 'short-trip', label: 'Short trip, may end early' };
  }
  if (dyn === SHIFTED) {
    return { kind: 'shifted', label: 'Time changed' };
  }
  if (UNKNOWN_DELAY.has(dyn) || prd.dly === true || prd.dly === 'true') {
    return { kind: 'delayed', label: 'Delayed' };
  }
  return null;
}

/**
 * Drops predictions CTA says to hide and moves canceled buses after the ones still coming,
 * keeping each group in the order CTA sent it.
 */
export function forRiders<T extends BusChangeFields>(predictions: readonly T[]): T[] {
  const shown = predictions.filter(prd => !isHiddenPrediction(prd));
  return [...shown.filter(prd => !isCanceled(prd)), ...shown.filter(isCanceled)];
}
