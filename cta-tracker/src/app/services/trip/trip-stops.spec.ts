import { describe, expect, it } from 'vitest';
import { busStopsAhead, stopsRidden } from './trip-stops';
import type { PatternsResponse } from '../bus-follow-fallback';

const point = (seq: number, stpid: string, stpnm: string) => ({ seq, typ: 'S', stpid, stpnm });

const patterns: PatternsResponse = {
  ptr: [
    { pid: 1, rtdir: 'Eastbound', pt: [point(1, 'a', 'A'), point(2, 'b', 'B'), point(3, 'c', 'C'), point(4, 'd', 'D')] },
    { pid: 2, rtdir: 'Westbound', pt: [point(1, 'd2', 'D'), point(2, 'a2', 'A')] }
  ]
};
const fallback = [{ id: 'z', name: 'Z' }];

describe('busStopsAhead', () => {
  it('lists the stops after the boarding stop in route order', () => {
    expect(busStopsAhead(patterns, 'Eastbound', 'b', fallback)).toEqual({
      options: [{ id: 'c', name: 'C' }, { id: 'd', name: 'D' }],
      inOrder: true
    });
  });

  it('falls back to the list by name with no pattern, or at the last stop', () => {
    expect(busStopsAhead(null, 'Eastbound', 'b', fallback)).toEqual({ options: fallback, inOrder: false });
    expect(busStopsAhead(patterns, 'Eastbound', 'd', fallback)).toEqual({ options: fallback, inOrder: false });
    expect(busStopsAhead(patterns, 'Westbound', 'b', fallback)).toEqual({ options: fallback, inOrder: false });
  });
});

describe('stopsRidden', () => {
  it('counts the stops reached, the last included, either way along the line', () => {
    expect(stopsRidden(['a', 'b', 'c', 'd'], 'a', 'c')).toBe(2);
    expect(stopsRidden(['a', 'b', 'c', 'd'], 'd', 'b')).toBe(2);
  });

  it('takes the nearest when a station is listed twice, and is null when either is missing', () => {
    expect(stopsRidden(['a', 'b', 'c', 'b', 'e'], 'b', 'c')).toBe(1);
    expect(stopsRidden(['a', 'b'], 'a', 'x')).toBeNull();
    expect(stopsRidden(undefined, 'a', 'b')).toBeNull();
  });
});
