import { describe, expect, it } from 'vitest';
import { LegOption } from './trip';
import { rideFraction, tripStrip, tripTimeline } from './trip-timeline';

const MIN = 60_000;
const T0 = new Date(2026, 11, 7, 21, 0).getTime();

function option(vehicleId: string, board: number, alight: number, extra: Partial<LegOption> = {}): LegOption {
  return {
    vehicleId, boardEpochMs: T0 + board * MIN, alightEpochMs: T0 + alight * MIN,
    status: '', headsign: 'Loop', scheduled: false, ...extra
  };
}

const firstLeg = [option('b2', 9, 21), option('b1', 4, 16)];
const secondLeg = [option('r1', 17, 30), option('r2', 20, 33), option('r3', 26, 39)];
const walks = [2];

describe('tripTimeline before boarding', () => {
  it('plans the soonest first vehicle and the first connection that can be made after the walk', () => {
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, null, null, T0);
    expect(line.legs[0].vehicleId).toBe('b1');
    expect(line.legs[0].boardable).toBe(true);
    // Off at 16, walk 2: ready at 18, so r1 at 17 is gone and r2 at 20 leaves 2 min.
    expect(line.legs[1].vehicleId).toBe('r2');
    expect(line.legs[1].connection).toEqual({ marginMinutes: 2, confidence: 'tight' });
    expect(line.legs[1].boardable).toBe(false);
    expect(line.arrivalEpochMs).toBe(T0 + 33 * MIN);
    expect(line.you).toEqual({ at: 'stop', leg: 0 });
  });

  it('leaves the connection unplanned while the first vehicle has no time at the alight stop', () => {
    const far = [{ ...option('b9', 26, 0), alightEpochMs: NaN }];
    const line = tripTimeline(2, [far, secondLeg], walks, null, null, T0);
    expect(line.legs[0].vehicleId).toBe('b9');
    expect(line.legs[0].alightEpochMs).toBeNaN();
    expect(line.legs[1].vehicleId).toBeNull();
    expect(line.arrivalEpochMs).toBeNaN();
  });

  it('follows the vehicle the rider tapped', () => {
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, null, null, T0, 'b2');
    expect(line.legs[0].vehicleId).toBe('b2');
    // Off at 21, ready at 23: r3 at 26 is likely.
    expect(line.legs[1].vehicleId).toBe('r3');
    expect(line.legs[1].connection?.confidence).toBe('likely');
    expect(line.arrivalEpochMs).toBe(T0 + 39 * MIN);
  });

  it('falls back to the soonest when the tapped vehicle is no longer listed', () => {
    expect(tripTimeline(2, [firstLeg, secondLeg], walks, null, null, T0, 'gone').legs[0].vehicleId).toBe('b1');
  });

  it('leaves the arrival untimed when no connection can be made yet', () => {
    const line = tripTimeline(2, [firstLeg, [option('r1', 17, 30)]], walks, null, null, T0);
    expect(line.legs[1].vehicleId).toBeNull();
    expect(line.legs[1].connection).toBeNull();
    expect(line.arrivalEpochMs).toBeNaN();
  });

  it('times a one-leg trip by the ride itself', () => {
    const line = tripTimeline(1, [firstLeg], [], null, null, T0);
    expect(line.arrivalEpochMs).toBe(T0 + 16 * MIN);
  });
});

describe('tripTimeline on the way', () => {
  it('puts the rider on the ride and chains the connection from when they get off', () => {
    const ride = { tripId: 't', legIndex: 0, vehicleId: 'b1', startedAt: T0 };
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, ride, { stopsLeft: 3, alightEpochMs: T0 + 10 * MIN }, T0 + 5 * MIN);
    expect(line.you).toEqual({ at: 'ride', leg: 0 });
    expect(line.legs[0].state).toBe('riding');
    expect(line.legs[0].stopsLeft).toBe(3);
    expect(line.legs[0].progress).toBeCloseTo(0.5);
    // Off at 10, ready at 12: r1 at 17 is likely.
    expect(line.legs[1].vehicleId).toBe('r1');
    expect(line.arrivalEpochMs).toBe(T0 + 30 * MIN);
  });

  it('puts the rider on the walk once off, and lets them board the next leg', () => {
    const ride = { tripId: 't', legIndex: 0, vehicleId: 'b1', startedAt: T0, alightedAt: T0 + 14 * MIN };
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, ride, null, T0 + 14 * MIN);
    expect(line.you).toEqual({ at: 'walk', leg: 0 });
    expect(line.legs[0].state).toBe('done');
    expect(line.legs[1].boardable).toBe(true);
    expect(line.legs[1].vehicleId).toBe('r1');
  });

  it('follows the connection the rider tapped once they are off', () => {
    const ride = { tripId: 't', legIndex: 0, vehicleId: 'b1', startedAt: T0, alightedAt: T0 + 14 * MIN };
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, ride, null, T0 + 14 * MIN, 'r3');
    expect(line.legs[1].vehicleId).toBe('r3');
    expect(line.legs[1].connection).toEqual({ marginMinutes: 10, confidence: 'likely' });
    expect(line.arrivalEpochMs).toBe(T0 + 39 * MIN);
  });

  it('counts from now once the walk is long done', () => {
    const ride = { tripId: 't', legIndex: 0, vehicleId: 'b1', startedAt: T0, alightedAt: T0 };
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, ride, null, T0 + 18.5 * MIN);
    // Ready at 18.5: r2 at 20 leaves 1.5 min.
    expect(line.legs[1].vehicleId).toBe('r2');
    expect(line.legs[1].connection?.marginMinutes).toBe(1);
  });

  it('ends at the last stop', () => {
    const ride = { tripId: 't', legIndex: 1, vehicleId: 'r1', startedAt: T0, alightedAt: T0 + 31 * MIN };
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, ride, null, T0 + 31 * MIN);
    expect(line.you).toEqual({ at: 'end' });
    expect(line.legs.map(leg => leg.state)).toEqual(['done', 'done']);
    expect(line.arrivalEpochMs).toBe(T0 + 31 * MIN);
  });
});

describe('tripTimeline while waiting at the stop', () => {
  it('keeps the rider at the stop with the picked vehicle, and chains the connection from where it gets them off', () => {
    const ride = { tripId: 't', legIndex: 0, vehicleId: 'b2', startedAt: T0, waiting: true, boardAt: T0 + 9 * MIN };
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, ride, null, T0);
    expect(line.you).toEqual({ at: 'stop', leg: 0 });
    expect(line.legs[0].state).toBe('upcoming');
    expect(line.legs[0].vehicleId).toBe('b2');
    expect(line.legs[0].boardable).toBe(true);
    // Off at 21, ready at 23: r3 at 26 is the first with a minute spare.
    expect(line.legs[1].vehicleId).toBe('r3');
    expect(line.arrivalEpochMs).toBe(T0 + 39 * MIN);
  });
});

describe('rideFraction', () => {
  it('runs by time and never sits right on a stop', () => {
    expect(rideFraction(T0, T0 + 10 * MIN, T0 + 5 * MIN)).toBeCloseTo(0.5);
    expect(rideFraction(T0, T0 + 10 * MIN, T0 - MIN)).toBe(0.08);
    expect(rideFraction(T0, T0 + 10 * MIN, T0 + 20 * MIN)).toBe(0.92);
    expect(rideFraction(T0, NaN, T0)).toBe(0.08);
  });
});

describe('tripStrip', () => {
  it('lays the trip out in time order from now', () => {
    const line = tripTimeline(2, [firstLeg, secondLeg], walks, null, null, T0);
    const strip = tripStrip(line, walks, T0);
    expect(strip.map(s => [s.kind, s.leg, (s.startMs - T0) / MIN, (s.endMs - T0) / MIN])).toEqual([
      ['wait', 0, 0, 4], ['ride', 0, 4, 16], ['walk', 1, 16, 18], ['wait', 1, 18, 20], ['ride', 1, 20, 33]
    ]);
    expect(strip.every(s => s.known)).toBe(true);
  });

  it('draws everything after an unknown time at a nominal length', () => {
    const far = [{ ...option('b9', 26, 0), alightEpochMs: NaN }];
    const strip = tripStrip(tripTimeline(2, [far, secondLeg], walks, null, null, T0), walks, T0);
    expect(strip.map(s => [s.kind, s.known])).toEqual([
      ['wait', true], ['ride', false], ['walk', false], ['wait', false], ['ride', false]
    ]);
  });
});
