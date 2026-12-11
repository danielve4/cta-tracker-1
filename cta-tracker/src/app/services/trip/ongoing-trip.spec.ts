import { describe, expect, it } from 'vitest';
import { ActiveRide, Trip, TripLeg, parseActiveRide } from './trip';
import { AUTO_END_AFTER_MS, autoEndAt, minutesWords, ongoingAsk, ongoingGlance, ongoingStage, ongoingTrip, tripIsOver } from './ongoing-trip';
import { formatClockTime } from '../arrival-time';

const MIN = 60_000;
const T0 = new Date(2026, 11, 11, 18, 0).getTime();

const bus: TripLeg = {
  mode: 'bus', route: '77', direction: 'Eastbound',
  boardId: '11200', boardName: 'Belmont & Mobile', alightId: '11290', alightName: 'Belmont & Kimball'
};
const train: TripLeg = {
  mode: 'train', route: 'Blue', direction: '',
  boardId: '40060', boardName: 'Belmont', alightId: '40790', alightName: 'Monroe'
};
const trip: Trip = { type: 'trip', id: 't1', name: 'Work', legs: [bus, train] };

const riding: ActiveRide = { tripId: 't1', legIndex: 0, vehicleId: '1234', startedAt: T0 };
const waiting: ActiveRide = { ...riding, waiting: true, boardAt: T0 + 4 * MIN };
const between: ActiveRide = { ...riding, alightedAt: T0 + 20 * MIN };
const arrived: ActiveRide = { tripId: 't1', legIndex: 1, vehicleId: '101', startedAt: T0 + 30 * MIN, alightedAt: T0 + 50 * MIN };

describe('the ride on the phone', () => {
  it('reads a ride for any trip', () => {
    expect(parseActiveRide(JSON.stringify(riding), T0 + MIN)).toEqual(riding);
    expect(parseActiveRide(JSON.stringify({ ...riding, tripId: '' }), T0)).toBeNull();
    expect(parseActiveRide('{', T0)).toBeNull();
  });
});

describe('where the rider is', () => {
  it('tells waiting, riding, walking to the next ride and arrived apart', () => {
    expect(ongoingStage(waiting, 2)).toBe('waiting');
    expect(ongoingStage(riding, 2)).toBe('riding');
    expect(ongoingStage(between, 2)).toBe('between');
    expect(ongoingStage(arrived, 2)).toBe('arrived');
    // Off the only ride of a one-ride trip is the end.
    expect(ongoingStage(between, 1)).toBe('arrived');
  });

  it('ends the trip AUTO_END_AFTER_MS after getting to the end, and not before', () => {
    const at = arrived.alightedAt!;
    expect(autoEndAt(arrived, 2)).toBe(at + AUTO_END_AFTER_MS);
    expect(tripIsOver(arrived, 2, at + AUTO_END_AFTER_MS - 1)).toBe(false);
    expect(tripIsOver(arrived, 2, at + AUTO_END_AFTER_MS)).toBe(true);
    expect(autoEndAt(between, 2)).toBeNull();
    expect(tripIsOver(between, 2, T0 + 5 * 60 * MIN)).toBe(false);
  });

  it('finds the trip the ride is on, and nothing once it is over or deleted', () => {
    expect(ongoingTrip(riding, [trip], T0)).toEqual({ ride: riding, trip });
    expect(ongoingTrip(null, [trip], T0)).toBeNull();
    expect(ongoingTrip(riding, [], T0)).toBeNull();
    expect(ongoingTrip({ ...riding, legIndex: 2 }, [trip], T0)).toBeNull();
    expect(ongoingTrip(arrived, [trip], arrived.alightedAt! + AUTO_END_AFTER_MS)).toBeNull();
  });
});

describe('what to ask CTA', () => {
  it('follows the ridden vehicle, and asks the stops of the one waited for or walked to', () => {
    expect(ongoingAsk(riding, 2)).toEqual({ kind: 'follow', legIndex: 0 });
    expect(ongoingAsk(waiting, 2)).toEqual({ kind: 'stops', legIndex: 0 });
    expect(ongoingAsk(between, 2)).toEqual({ kind: 'stops', legIndex: 1 });
    expect(ongoingAsk(arrived, 2)).toBeNull();
  });
});

describe('the pill', () => {
  const now = T0 + 2 * MIN;

  it('gives a clock time beside the minutes', () => {
    const at = T0 + 14 * MIN;
    expect(ongoingGlance(trip, riding, { alightEpochMs: at }, now)).toEqual({
      text: 'On the #77 bus to Belmont & Kimball', time: `Off ${formatClockTime(at)}, 12 min`, legIndex: 0
    });
  });

  it('says Arrive on the last ride', () => {
    const ride: ActiveRide = { tripId: 't1', legIndex: 1, vehicleId: '101', startedAt: T0 };
    const at = T0 + 20 * MIN;
    const glance = ongoingGlance(trip, ride, { alightEpochMs: at }, now);
    expect(glance.text).toBe('On the Blue Line to Monroe');
    expect(glance.time).toBe(`Arrive ${formatClockTime(at)}, 18 min`);
  });

  it('times the vehicle waited for, from CTA or as last known', () => {
    expect(ongoingGlance(trip, waiting, {}, now).time).toBe(`Comes ${formatClockTime(T0 + 4 * MIN)}, 2 min`);
    expect(ongoingGlance(trip, waiting, { boardEpochMs: T0 + 5 * MIN }, now)).toEqual({
      text: 'Waiting for the #77 bus at Belmont & Mobile', time: `Comes ${formatClockTime(T0 + 5 * MIN)}, 3 min`, legIndex: 0
    });
  });

  it('points the walk at the next ride, with its time once one can be made', () => {
    const glance = ongoingGlance(trip, between, {}, now);
    expect(glance).toEqual({ text: 'Walk to Belmont for the Blue Line', time: '', legIndex: 1 });
    expect(ongoingGlance(trip, between, { nextBoardEpochMs: T0 + 9 * MIN }, now).time)
      .toBe(`Leaves ${formatClockTime(T0 + 9 * MIN)}, 7 min`);
  });

  it('says when the rider got to the end', () => {
    expect(ongoingGlance(trip, arrived, {}, now)).toEqual({
      text: 'Arrived at Monroe', time: formatClockTime(arrived.alightedAt!), legIndex: 1
    });
  });

  it('shows no time while none is known', () => {
    expect(ongoingGlance(trip, riding, { alightEpochMs: null }, now).time).toBe('');
    expect(ongoingGlance(trip, riding, { alightEpochMs: NaN }, now).time).toBe('');
  });

  it('rounds minutes as the countdowns do, and says now at a minute or less', () => {
    expect(minutesWords(T0 + 89_000, T0)).toBe('now');
    expect(minutesWords(T0 - MIN, T0)).toBe('now');
    expect(minutesWords(T0 + 2 * MIN, T0)).toBe('2 min');
    expect(minutesWords(T0 + 12.4 * MIN, T0)).toBe('12 min');
  });
});
