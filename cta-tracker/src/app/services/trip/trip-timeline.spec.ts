import { describe, expect, it } from 'vitest';
import { LegOption } from './trip';
import { choiceCost, rideFraction, tripTimeline } from './trip-timeline';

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
    // Off at 22, walk 2: ready at 24, so r3 at 26 is the connection.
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

  it('chains a third ride from the second one', () => {
    const thirdLeg = [option('c1', 34, 45), option('c2', 38, 50)];
    const line = tripTimeline(3, [firstLeg, secondLeg, thirdLeg], [2, 3], null, null, T0);
    // r2 is off at 33, walk 3: ready at 36, so c1 at 34 is gone and c2 at 38 leaves 2 min.
    expect(line.legs[2].vehicleId).toBe('c2');
    expect(line.legs[2].connection).toEqual({ marginMinutes: 2, confidence: 'tight' });
    expect(line.arrivalEpochMs).toBe(T0 + 50 * MIN);
  });

  it('plans a connection on the timetable when nothing live can be made, and live wins once it can', () => {
    const scheduled = option('timetable-x', 40, 55, { status: 'scheduled', scheduled: true, timetable: true });
    const thirdLive = [option('c1', 34, 45)];
    const line = tripTimeline(3, [firstLeg, secondLeg, [...thirdLive, scheduled]], [2, 3], null, null, T0);
    // Ready at 36: c1 at 34 is gone, so the scheduled ride at 40 is the plan, never more than tight.
    expect(line.legs[2].vehicleId).toBe('timetable-x');
    expect(line.legs[2].fromTimetable).toBe(true);
    expect(line.legs[2].connection).toEqual({ marginMinutes: 4, confidence: 'tight' });
    expect(line.arrivalEpochMs).toBe(T0 + 55 * MIN);
    const live = tripTimeline(3, [firstLeg, secondLeg, [option('c2', 38, 50), scheduled]], [2, 3], null, null, T0);
    expect(live.legs[2].vehicleId).toBe('c2');
    expect(live.legs[2].fromTimetable).toBe(false);
  });

  it('plans the first ride on the timetable when nothing is live there', () => {
    const scheduled = option('timetable-y', 10, 22, { status: 'scheduled', scheduled: true, timetable: true });
    const line = tripTimeline(2, [[scheduled], secondLeg], walks, null, null, T0);
    expect(line.legs[0].fromTimetable).toBe(true);
    // Off at 22, walk 2: ready at 24, so r3 at 26 is the connection.
    expect(line.legs[1].vehicleId).toBe('r3');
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
    // Off at 22, walk 2: ready at 24, so r3 at 26 is the connection.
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
    // Off at 22, walk 2: ready at 24, so r3 at 26 is the connection.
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

describe('choiceCost', () => {
  const soonest = (legs: LegOption[][]) => tripTimeline(legs.length, legs, walks, null, null, T0);
  const picked = (legs: LegOption[][], id: string) => tripTimeline(legs.length, legs, walks, null, null, T0, id);

  it('is null when nothing later is picked', () => {
    const legs = [firstLeg, secondLeg];
    expect(choiceCost(soonest(legs), soonest(legs))).toBeNull();
    expect(choiceCost(soonest(legs), picked(legs, 'b1'))).toBeNull();
  });

  it('says how much later a later train gets in on a one-leg trip', () => {
    const legs = [[option('t1', 3, 17), option('t2', 22, 36)]];
    expect(choiceCost(soonest(legs), picked(legs, 't2'))).toEqual({
      pickedBoardMs: T0 + 22 * MIN, soonestBoardMs: T0 + 3 * MIN, laterByMin: 19
    });
  });

  it('can be zero when a later first vehicle still makes the same connection', () => {
    // b1 off at 16 and b2 off at 21: both are ready for r3 at 26 once r1 and r2 are out of reach.
    const second = [option('r3', 26, 39)];
    const cost = choiceCost(soonest([firstLeg, second]), picked([firstLeg, second], 'b2'));
    expect(cost?.laterByMin).toBe(0);
  });

  it('is null while the picked vehicle has no time at the alight stop', () => {
    const legs = [[option('t1', 3, 17), { ...option('t2', 22, 0), alightEpochMs: NaN }]];
    expect(choiceCost(soonest(legs), picked(legs, 't2'))).toBeNull();
  });
});
