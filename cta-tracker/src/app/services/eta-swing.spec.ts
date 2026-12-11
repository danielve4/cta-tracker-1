import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ETA_SWING_MINUTES, FORGET_AFTER_MS, PASSED_GRACE_MS, SwingBaselines, etaSwingChoiceTitle,
  isTrackedLive, markedSwing, observeArrivals, parseEtaSwingMinutes, parseSwingBaselines, swingLabel,
  swingMinutes, swingSpoken
} from './eta-swing';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 11, 23, 0);
const stop = 'bus:1234';
const live = (id: string, at: number, status = '') => ({ id, arrivalEpochMs: at, status });

describe('observeArrivals', () => {
  it('keeps the first time a vehicle was shown with and follows its latest', () => {
    let b = observeArrivals({}, stop, [live('8001:1', T0 + 10 * MIN)], T0);
    b = observeArrivals(b, stop, [live('8001:1', T0 + 14 * MIN)], T0 + 30_000);
    expect(b[`${stop}|8001:1`]).toEqual({ f: T0 + 10 * MIN, l: T0 + 14 * MIN, s: T0 + 30_000 });
    expect(swingMinutes(b, stop, live('8001:1', T0 + 14 * MIN))).toBe(4);
  });

  it('never starts from a scheduled, canceled or timeless row', () => {
    const b = observeArrivals({}, stop, [
      live('a', T0 + 5 * MIN, 'scheduled'), live('b', T0 + 5 * MIN, 'canceled'), live('c', NaN)
    ], T0);
    expect(b).toEqual({});
  });

  it('a train first seen scheduled starts from its first live time', () => {
    let b = observeArrivals({}, 'train:40380', [live('801:30', T0 + 8 * MIN, 'scheduled')], T0);
    b = observeArrivals(b, 'train:40380', [live('801:30', T0 + 9 * MIN)], T0 + 30_000);
    expect(b['train:40380|801:30'].f).toBe(T0 + 9 * MIN);
  });

  it('forgets a vehicle once it passes the stop', () => {
    let b = observeArrivals({}, stop, [live('v', T0 + 3 * MIN), live('w', T0 + 12 * MIN)], T0);
    b = observeArrivals(b, stop, [live('w', T0 + 12 * MIN)], T0 + 2 * MIN);
    expect(Object.keys(b)).toEqual([`${stop}|w`]);
  });

  it('keeps a far-off vehicle that drops from one answer', () => {
    let b = observeArrivals({}, stop, [live('v', T0 + 20 * MIN)], T0);
    b = observeArrivals(b, stop, [], T0 + MIN);
    expect(b[`${stop}|v`]).toBeDefined();
    expect(T0 + 20 * MIN > T0 + MIN + PASSED_GRACE_MS).toBe(true);
  });

  it('leaves other stops alone until they go stale', () => {
    const other: SwingBaselines = { 'bus:9|x': { f: T0, l: T0, s: T0 } };
    expect(observeArrivals(other, stop, [], T0 + MIN)['bus:9|x']).toBeDefined();
    expect(observeArrivals(other, stop, [], T0 + FORGET_AFTER_MS)['bus:9|x']).toBeUndefined();
  });

  it('returns the same object when nothing worth saving changed', () => {
    const b = observeArrivals({}, stop, [live('v', T0 + 10 * MIN)], T0);
    expect(observeArrivals(b, stop, [live('v', T0 + 10 * MIN)], T0 + 15_000)).toBe(b);
    expect(observeArrivals(b, stop, [live('v', T0 + 10 * MIN)], T0 + MIN)).not.toBe(b);
  });
});

describe('markedSwing', () => {
  const b = observeArrivals({}, stop, [live('v', T0 + 10 * MIN)], T0);

  it('marks a move of at least the threshold, either way', () => {
    expect(markedSwing(b, stop, live('v', T0 + 13 * MIN), 3)).toBe(3);
    expect(markedSwing(b, stop, live('v', T0 + 6 * MIN), 3)).toBe(-4);
    expect(markedSwing(b, stop, live('v', T0 + 12 * MIN), 3)).toBeNull();
  });

  it('rounds seconds of drift to whole minutes', () => {
    expect(markedSwing(b, stop, live('v', T0 + 12 * MIN + 29_000), 3)).toBeNull();
    expect(markedSwing(b, stop, live('v', T0 + 12 * MIN + 31_000), 3)).toBe(3);
  });

  it('marks nothing when off, unseen or no longer live', () => {
    expect(markedSwing(b, stop, live('v', T0 + 20 * MIN), 0)).toBeNull();
    expect(markedSwing(b, stop, live('other', T0 + 20 * MIN), 3)).toBeNull();
    expect(markedSwing(b, stop, live('v', T0 + 20 * MIN, 'scheduled'), 3)).toBeNull();
    expect(markedSwing(b, 'bus:9', live('v', T0 + 20 * MIN), 3)).toBeNull();
  });
});

describe('wording and parsing', () => {
  it('labels later with a plus and sooner with a minus sign', () => {
    expect(swingLabel(4)).toBe('+4');
    expect(swingLabel(-3)).toBe('−3');
    expect(swingSpoken(4)).toBe('4 min later than first shown');
    expect(swingSpoken(-3)).toBe('3 min sooner than first shown');
  });

  it('reads the setting, falling back to 3 min', () => {
    expect(parseEtaSwingMinutes(null)).toBe(DEFAULT_ETA_SWING_MINUTES);
    expect(DEFAULT_ETA_SWING_MINUTES).toBe(3);
    expect(parseEtaSwingMinutes('5')).toBe(5);
    expect(parseEtaSwingMinutes('0')).toBe(0);
    expect(parseEtaSwingMinutes('7')).toBe(3);
    expect(etaSwingChoiceTitle(0)).toBe('Off');
    expect(etaSwingChoiceTitle(10)).toBe('10 min');
  });

  it('drops malformed saved data', () => {
    expect(parseSwingBaselines('nope')).toEqual({});
    expect(parseSwingBaselines('[]')).toEqual({});
    expect(parseSwingBaselines('{"a":{"f":1,"l":2,"s":3},"b":{"f":"x"}}')).toEqual({ a: { f: 1, l: 2, s: 3 } });
  });

  it('treats only live rows as tracked', () => {
    expect(isTrackedLive(live('a', T0, 'due'))).toBe(true);
    expect(isTrackedLive(live('a', T0, 'delayed'))).toBe(true);
    expect(isTrackedLive(live('a', T0, 'canceled'))).toBe(false);
  });
});
