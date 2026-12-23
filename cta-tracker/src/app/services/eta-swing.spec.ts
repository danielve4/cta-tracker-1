import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ETA_SWING_MINUTES, FORGET_AFTER_MS, PASSED_GRACE_MS, SwingBaselines, etaSwingChoiceTitle,
  firstShownEpochMs, isTrackedLive, markedSwing, observeArrivals, parseEtaSwingMinutes, parseSwingBaselines,
  serializeSwingBaselines, swingLabel, swingMinutes, swingSpoken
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

describe('a run that comes back on a later trip', () => {
  const california = 'train:40570';
  const run = '123:30111';
  const chicago = (day: number, hour: number, minute: number) => Date.UTC(2026, 11, day, hour + 6, minute);

  /** The stop opened at `openedAt` with a train due at `due`, then nothing until the app is opened again. */
  const closedAfter = (openedAt: number, due: number): SwingBaselines =>
    parseSwingBaselines(serializeSwingBaselines(observeArrivals({}, california, [live(run, due)], openedAt)));

  it('starts over hours later: 9:12 PM is not crossed out over 1:51 AM', () => {
    const saved = closedAfter(chicago(22, 21, 0), chicago(22, 21, 12));
    const now = chicago(23, 1, 39);
    const back = live(run, chicago(23, 1, 51));
    expect(markedSwing(saved, california, back, 3)).toBeNull();
    const b = observeArrivals(saved, california, [back], now);
    expect(b[`${california}|${run}`]).toEqual({ f: back.arrivalEpochMs, l: back.arrivalEpochMs, s: now });
    expect(markedSwing(b, california, back, 3)).toBeNull();
    expect(markedSwing(b, california, live(run, back.arrivalEpochMs + 4 * MIN), 3)).toBe(4);
  });

  it('starts over the next day, and on a short line within the half hour', () => {
    const saved = closedAfter(T0, T0 + 5 * MIN);
    for (const later of [24, 30, 50, 24 * 60]) {
      const back = live(run, T0 + (5 + later) * MIN);
      expect(firstShownEpochMs(saved, california, back)).toBeNull();
      const b = observeArrivals(saved, california, [back], T0 + later * MIN);
      expect(swingMinutes(b, california, back)).toBe(0);
    }
  });

  it('starts over with the stop left open, from one refresh to the next', () => {
    let b = observeArrivals({}, california, [live(run, T0 + MIN)], T0);
    b = observeArrivals(b, california, [live(run, T0 + 27 * MIN)], T0 + 2 * MIN);
    expect(b[`${california}|${run}`].f).toBe(T0 + 27 * MIN);
  });

  it('keeps the first time of a late train still on its way, with the app closed past that time', () => {
    const saved = closedAfter(T0, T0 + 6 * MIN);
    const late = live(run, T0 + 20 * MIN);
    expect(firstShownEpochMs(saved, california, late)).toBe(T0 + 6 * MIN);
    const b = observeArrivals(saved, california, [late], T0 + 15 * MIN);
    expect(markedSwing(b, california, late, 3)).toBe(14);
  });

  it('keeps the first time of a train that slips past 20 minutes a little at a time', () => {
    let b: SwingBaselines = {};
    for (let minute = 0; minute <= 40; minute++) {
      b = observeArrivals(b, california, [live(run, T0 + (8 + minute) * MIN)], T0 + minute * MIN);
    }
    expect(swingMinutes(b, california, live(run, T0 + 48 * MIN))).toBe(40);
  });

  it('listed twice in one answer, follows the trip it is on and marks only that one', () => {
    const soon = live(run, T0 + 9 * MIN);
    const next = live(run, T0 + 34 * MIN);
    let b = observeArrivals({}, california, [live(run, T0 + 5 * MIN), next], T0);
    b = observeArrivals(b, california, [soon, next], T0 + MIN);
    expect(markedSwing(b, california, soon, 3)).toBe(4);
    expect(markedSwing(b, california, next, 3)).toBeNull();
  });

  it('works the same for a bus', () => {
    const b = observeArrivals({}, stop, [live('8001:164', T0 + 5 * MIN)], T0);
    const tomorrow = live('8001:164', T0 + (24 * 60 + 7) * MIN);
    expect(markedSwing(b, stop, tomorrow, 3)).toBeNull();
    expect(swingMinutes(observeArrivals(b, stop, [tomorrow], T0 + 24 * 60 * MIN), stop, tomorrow)).toBe(0);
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
    for (const bad of ['nope', '[]', 'null', '3', '{"v":2}', '{"v":2,"times":3}']) {
      expect(parseSwingBaselines(bad)).toEqual({});
    }
    expect(parseSwingBaselines('{"v":2,"times":{"a":{"f":1,"l":2,"s":3},"b":{"f":"x"},"c":null}}'))
      .toEqual({ a: { f: 1, l: 2, s: 3 } });
  });

  it('reads back what it saves, and leaves out times saved before 1.28.1', () => {
    const b = observeArrivals({}, stop, [live('v', T0 + 10 * MIN)], T0);
    expect(parseSwingBaselines(serializeSwingBaselines(b))).toEqual(b);
    expect(parseSwingBaselines(JSON.stringify(b))).toEqual({});
  });

  it('treats only live rows as tracked', () => {
    expect(isTrackedLive(live('a', T0, 'due'))).toBe(true);
    expect(isTrackedLive(live('a', T0, 'delayed'))).toBe(true);
    expect(isTrackedLive(live('a', T0, 'canceled'))).toBe(false);
  });
});
