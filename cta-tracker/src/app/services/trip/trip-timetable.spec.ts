import { describe, expect, it } from 'vitest';
import { TripLeg } from './trip';
import { aheadSentences, lastRideSentence, pickedMoment, planAhead, serviceEnd, timetableFrom, withTimetable } from './trip-timetable';
import { estimateAlights } from './trip-options';
import { LegOption } from './trip';

const MIN = 60_000;
const NOW = new Date(2026, 11, 8, 23, 0).getTime();

const blue: TripLeg = { mode: 'train', route: 'Blue', direction: '', boardId: '40890', boardName: "O'Hare", alightId: '40380', alightName: 'Clark/Lake' };
const bus: TripLeg = { mode: 'bus', route: '77', direction: 'Eastbound', boardId: '1932', boardName: 'Belmont & Western', alightId: '1940', alightName: 'Belmont & Clark' };

describe('serviceEnd', () => {
  it('passes the last and first rides through while service runs', () => {
    expect(serviceEnd({ route: 'Blue', known: true, rides: [{ board: NOW + 5 * MIN, alight: NOW + 50 * MIN, head: 'Forest Park', id: 'a' }], last: NOW + 90 * MIN, first: NOW + 6 * 60 * MIN }, NOW))
      .toEqual({ last: NOW + 90 * MIN, first: NOW + 6 * 60 * MIN, over: false });
  });
  it('says service is over when the next ride is past the break', () => {
    expect(serviceEnd({ route: '77', known: true, rides: [{ board: NOW + 5 * 60 * MIN, alight: NOW + 5 * 60 * MIN + 20 * MIN, head: '', id: 'b' }], last: NOW + 26 * 60 * MIN, first: null }, NOW))
      .toEqual({ last: null, first: NOW + 5 * 60 * MIN, over: true });
  });
  it('knows nothing of an unknown route', () => {
    expect(serviceEnd({ route: '77', known: false }, NOW)).toBeNull();
  });
});

describe('lastRideSentence', () => {
  it('names a last ride within two hours', () => {
    expect(lastRideSentence(blue, { last: NOW + 38 * MIN, first: null, over: false }, NOW))
      .toBe("Last Blue Line from O'Hare that gets to Clark/Lake leaves 11:38 PM, by CTA's timetable.");
  });
  it('says nothing about a last ride far off', () => {
    expect(lastRideSentence(blue, { last: NOW + 4 * 60 * MIN, first: null, over: false }, NOW)).toBeNull();
  });
  it('gives the first ride once service has stopped', () => {
    expect(lastRideSentence(bus, { last: null, first: NOW + 6 * 60 * MIN, over: true }, NOW))
      .toBe("No #77 bus from Belmont & Western to Belmont & Clark until 5:00 AM tomorrow, by CTA's timetable.");
  });
});

describe('planAhead', () => {
  const start = NOW;
  it('chains legs with the walk and a minute to spare', () => {
    const plan = planAhead([bus, blue], [4], [
      [{ board: start + 3 * MIN, alight: start + 15 * MIN, head: 'Inner Drive', id: '1' }],
      [
        { board: start + 19 * MIN, alight: start + 40 * MIN, head: 'Forest Park', id: 'x' },
        { board: start + 21 * MIN, alight: start + 42 * MIN, head: 'Forest Park', id: 'y' }
      ]
    ], start);
    expect(plan.stuck).toBeNull();
    expect(plan.legs[1].board).toBe(start + 21 * MIN);
    expect(plan.arrival).toBe(start + 42 * MIN);
    expect(aheadSentences(plan, [4], NOW)).toEqual([
      '#77 bus toward Inner Drive from Belmont & Western at 11:03 PM, off at Belmont & Clark 11:15 PM.',
      'Walk 4 min.',
      "Blue Line toward Forest Park from O'Hare at 11:21 PM, off at Clark/Lake 11:42 PM.",
      'Arrive 11:42 PM.'
    ]);
  });
  it('stops at a leg with nothing to make', () => {
    const plan = planAhead([bus, blue], [4], [[{ board: start + 3 * MIN, alight: start + 15 * MIN, head: '', id: '1' }], []], start);
    expect(plan.stuck).toBe(1);
    expect(aheadSentences(plan, [4], NOW).at(-1)).toBe("CTA's timetable lists no connection you can make after that.");
  });
});

describe('pickedMoment', () => {
  it('is today when still to come, else tomorrow', () => {
    expect(pickedMoment('23:30', NOW)).toBe(NOW + 30 * MIN);
    expect(pickedMoment('07:00', NOW)).toBe(NOW + 8 * 60 * MIN);
    expect(pickedMoment('7', NOW)).toBeNaN();
  });
});

describe('estimateAlights', () => {
  const option = (board: number, alight = NaN): LegOption =>
    ({ vehicleId: 'v', boardEpochMs: board, alightEpochMs: alight, status: '', headsign: '', scheduled: false });
  it('adds the nearest scheduled ride length to a time CTA has not given', () => {
    const [timed, untimed] = estimateAlights([option(NOW, NOW + 20 * MIN), option(NOW + 10 * MIN)],
      [{ board: NOW + 12 * MIN, alight: NOW + 40 * MIN, head: '', id: '1' }, null]);
    expect(timed.estimated).toBeUndefined();
    expect(untimed).toMatchObject({ alightEpochMs: NOW + 38 * MIN, estimated: true });
  });
  it('leaves a vehicle with no ride near it alone', () => {
    expect(estimateAlights([option(NOW)], [{ board: NOW + 2 * 60 * MIN, alight: NOW + 3 * 60 * MIN, head: '', id: '1' }])[0].estimated).toBeUndefined();
  });
});

describe('withTimetable', () => {
  const live = (id: string, board: number): LegOption => ({
    vehicleId: id, boardEpochMs: NOW + board * MIN, alightEpochMs: NOW + (board + 20) * MIN,
    status: '', headsign: 'Forest Park', scheduled: false
  });
  const ride = (id: string, board: number) => ({ board: NOW + board * MIN, alight: NOW + (board + 21) * MIN, head: 'Forest Park', id });

  it('adds only scheduled rides past the last live vehicle, marked as from the timetable', () => {
    const options = withTimetable([live('101', 4), live('102', 12)], [ride('a', 10), ride('b', 14), ride('c', 20), ride('d', 28)], NOW);
    // 14 is within three minutes of the live 12, so it is most likely that same train.
    expect(options.map(o => o.vehicleId)).toEqual(['101', '102', 'timetable-c-' + (NOW + 20 * MIN), 'timetable-d-' + (NOW + 28 * MIN)]);
    const scheduled = options[2];
    expect(scheduled.timetable).toBe(true);
    expect(scheduled.scheduled).toBe(true);
    expect(scheduled.status).toBe('scheduled');
    expect(scheduled.alightEpochMs).toBe(NOW + 41 * MIN);
    expect(scheduled.headsign).toBe('Forest Park');
  });

  it('starts from now when nothing live is listed', () => {
    const options = withTimetable([], [ride('a', -2), ride('b', 6)], NOW);
    expect(options.map(o => o.boardEpochMs)).toEqual([NOW + 6 * MIN]);
  });

  it('asks from the last live time, rounded down', () => {
    expect(timetableFrom([live('101', 4), live('102', 23)], NOW, 10 * MIN)).toBe(NOW + 20 * MIN);
    expect(timetableFrom([], NOW + 7 * MIN, 10 * MIN)).toBe(NOW);
  });
});
