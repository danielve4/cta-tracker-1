import { describe, expect, it } from 'vitest';
import { busStopsAhead, busStopsBetween, markerOnPips, pipsThatFit, ridePips, stopsRidden, trainHeadsPast, trainStopsBetween } from './trip-stops';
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

describe('busStopsBetween', () => {
  it('lists the stops between the two, in route order', () => {
    expect(busStopsBetween(patterns, 'Eastbound', 'a', 'd')).toEqual(['B', 'C']);
    expect(busStopsBetween(patterns, 'Eastbound', 'a', 'b')).toEqual([]);
  });
  it('gives nothing when the stop to get off at comes before the one to get on at', () => {
    expect(busStopsBetween(patterns, 'Eastbound', 'c', 'a')).toBeNull();
    expect(busStopsBetween(null, 'Eastbound', 'a', 'd')).toBeNull();
  });
});

describe('trainStopsBetween', () => {
  const name = (id: string) => id.toUpperCase();
  it('lists stations either way along the line', () => {
    expect(trainStopsBetween(['a', 'b', 'c', 'd'], name, 'a', 'd')).toEqual(['B', 'C']);
    expect(trainStopsBetween(['a', 'b', 'c', 'd'], name, 'd', 'a')).toEqual(['C', 'B']);
  });
  it('takes the shortest span on a line that lists a station twice', () => {
    expect(trainStopsBetween(['k', 'x', 'l', 'm', 'x'], name, 'm', 'x')).toEqual([]);
    expect(trainStopsBetween(['k', 'x', 'l', 'm', 'x'], name, 'k', 'x')).toEqual([]);
  });
  it('gives nothing for a station not on the line', () => {
    expect(trainStopsBetween(['a', 'b'], name, 'a', 'q')).toBeNull();
    expect(trainStopsBetween(undefined, name, 'a', 'b')).toBeNull();
  });
});

describe('ridePips', () => {
  const names = (n: number) => Array.from({ length: n }, (_, k) => `S${k}`);
  it('shows every stop, evenly spaced, when they fit', () => {
    const { pips, positions } = ridePips(names(3), 5);
    expect(pips.map(pip => pip.at)).toEqual([0.25, 0.5, 0.75]);
    expect(positions).toEqual([0.25, 0.5, 0.75]);
  });
  it('shows the first few and the last few around an ellipsis when they do not', () => {
    const { pips, positions } = ridePips(names(20), 7);
    expect(pips.map(pip => pip.kind === 'stop' ? pip.name : `+${pip.count}`))
      .toEqual(['S0', 'S1', 'S2', '+14', 'S17', 'S18', 'S19']);
    expect(pips).toHaveLength(7);
    expect(positions).toHaveLength(20);
    expect(positions[5]).toBe(positions[3]);
    expect(positions[19]).toBeCloseTo(7 / 8);
  });
  it('shows the ellipsis alone on a line too short for more', () => {
    expect(ridePips(names(9), 2).pips).toEqual([{ kind: 'more', count: 9, at: 0.5 }]);
    expect(ridePips(names(9), 0).pips).toEqual([]);
  });
  it('fits one mark per spacing, leaving room at the ends', () => {
    expect(pipsThatFit(0)).toBe(0);
    expect(pipsThatFit(48)).toBe(2);
    expect(pipsThatFit(300)).toBe(19);
  });
});

describe('markerOnPips', () => {
  const positions = [0.25, 0.5, 0.75];
  it('holds the marker before the stop the vehicle heads to next', () => {
    // Four stops left (the three on the way and the one to get off at): not past the first.
    expect(markerOnPips(positions, 4, 0.6)).toBe(0.25);
    // Two left: between the second and the third.
    expect(markerOnPips(positions, 2, 0.6)).toBe(0.6);
    expect(markerOnPips(positions, 2, 0.1)).toBe(0.5);
    // Only the stop to get off at is left.
    expect(markerOnPips(positions, 1, 0.3)).toBe(0.75);
  });
  it('goes by time alone when the stops left are not known', () => {
    expect(markerOnPips(positions, null, 0.6)).toBe(0.6);
  });
});

describe('trainHeadsPast', () => {
  const blue = ['ohare', 'rosemont', 'belmont', 'clark', 'uic', 'forest'];
  const names: Record<string, string> = {
    ohare: "O'Hare", rosemont: 'Rosemont', belmont: 'Belmont', clark: 'Clark/Lake', uic: 'UIC-Halsted', forest: 'Forest Park'
  };
  const nameOf = (id: string) => names[id] ?? '';

  it('is true when the headsign is the alight station or past it, either way along the line', () => {
    expect(trainHeadsPast(blue, nameOf, 'ohare', 'forest', 'Forest Park')).toBe(true);
    expect(trainHeadsPast(blue, nameOf, 'belmont', 'clark', 'Forest Park')).toBe(true);
    expect(trainHeadsPast(blue, nameOf, 'clark', 'rosemont', 'O\u2019Hare')).toBe(true);
    expect(trainHeadsPast(blue, nameOf, 'belmont', 'clark', 'UIC-Halsted')).toBe(true);
  });

  it('is false for a train going the other way, one ending short, or a headsign on no station', () => {
    expect(trainHeadsPast(blue, nameOf, 'belmont', 'clark', "O'Hare")).toBe(false);
    expect(trainHeadsPast(blue, nameOf, 'belmont', 'forest', 'UIC-Halsted')).toBe(false);
    expect(trainHeadsPast(blue, nameOf, 'belmont', 'clark', 'Loop')).toBe(false);
    expect(trainHeadsPast(undefined, nameOf, 'belmont', 'clark', 'Forest Park')).toBe(false);
  });
});
