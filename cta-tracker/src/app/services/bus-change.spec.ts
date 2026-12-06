import { describe, expect, it } from 'vitest';
import { busChange, forRiders, isCanceled, isHiddenPrediction } from './bus-change';

describe('busChange', () => {
  it('reads a bus with no change as running normally', () => {
    expect(busChange({ dyn: 0, flagstop: 0, dly: false })).toBeNull();
    expect(busChange({})).toBeNull();
  });

  it('ignores changes that mean nothing to a rider, and a cancel CTA says not to show yet', () => {
    for (const dyn of [2, 6, 8, 12, 13, 19]) {
      expect(busChange({ dyn })).toBeNull();
    }
  });

  it('calls out canceled buses, scheduled or added', () => {
    expect(busChange({ dyn: 1 })?.kind).toBe('canceled');
    expect(busChange({ dyn: 18 })?.kind).toBe('canceled');
  });

  it('warns that an express bus or a drop-off-only stop will not pick up', () => {
    expect(busChange({ dyn: 4 })).toEqual({ kind: 'drop-off-only', label: "Drop-off only, won't pick up" });
    expect(busChange({ dyn: 0, flagstop: 2 })?.kind).toBe('drop-off-only');
    expect(busChange({ dyn: 0, flagstop: 1 })).toBeNull();
  });

  it('flags short-turned and split trips', () => {
    expect(busChange({ dyn: 9 })?.kind).toBe('short-trip');
    expect(busChange({ dyn: 10 })?.kind).toBe('short-trip');
  });

  it('notes a shifted time', () => {
    expect(busChange({ dyn: 3 })?.kind).toBe('shifted');
  });

  it('shows delays from dyn and from dly', () => {
    expect(busChange({ dyn: 14 })?.kind).toBe('delayed');
    expect(busChange({ dyn: 15 })?.kind).toBe('delayed');
    expect(busChange({ dyn: 0, dly: true })?.kind).toBe('delayed');
    expect(busChange({ dly: 'true' })?.kind).toBe('delayed');
  });

  it('never calls a canceled bus delayed', () => {
    expect(busChange({ dyn: 1, dly: true })?.kind).toBe('canceled');
  });
});

describe('isHiddenPrediction and isCanceled', () => {
  it('hides invalidated trips only', () => {
    expect(isHiddenPrediction({ dyn: 16 })).toBe(true);
    expect(isHiddenPrediction({ dyn: 17 })).toBe(true);
    expect(isHiddenPrediction({ dyn: 1 })).toBe(false);
  });

  it('knows a canceled bus', () => {
    expect(isCanceled({ dyn: 1 })).toBe(true);
    expect(isCanceled({ dyn: 12 })).toBe(false);
  });
});

describe('forRiders', () => {
  it('drops invalidated trips and puts canceled buses last, keeping CTA order otherwise', () => {
    const predictions = [
      { vid: 'a', dyn: 1 },
      { vid: 'b', dyn: 0 },
      { vid: 'c', dyn: 16 },
      { vid: 'd', dyn: 4 },
      { vid: 'e', dyn: 18 }
    ];
    expect(forRiders(predictions).map(p => p.vid)).toEqual(['b', 'd', 'a', 'e']);
  });
});
