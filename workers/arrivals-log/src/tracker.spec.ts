import { describe, expect, it } from 'vitest';
import { HORIZONS_MIN, track, type Answer, type PendingByKey, type Sighting, type Visit } from './tracker';

const T0 = 1_766_450_000;
const MIN = 60;

function train(eta: number, over: Partial<Sighting> = {}): Sighting {
  return {
    stop: '40570', route: 'Blue', dir: '5', vehicle: '112', trip: '', dest: 'Forest Park',
    eta, live: true, delayed: false, canceled: false, ...over
  };
}

function bus(eta: number, over: Partial<Sighting> = {}): Sighting {
  return train(eta, { stop: '8389', route: '77', dir: 'Eastbound', vehicle: '1722', trip: '901', dest: 'Diversey', ...over });
}

/** Runs one look a minute, each listing what `at(minute)` says, or null for no answer. */
function play(minutes: number, at: (minute: number) => Sighting[] | null, stops = ['40570', '8389']) {
  let pending: PendingByKey = {};
  const visits: Visit[] = [];
  for (let minute = 0; minute <= minutes; minute++) {
    const sightings = at(minute);
    const answers: Answer[] = sightings ? [{ stops, sightings }] : [];
    const step = track(pending, answers, T0 + minute * MIN);
    pending = step.pending;
    visits.push(...step.visits);
  }
  return { pending, visits };
}

describe('a train that comes', () => {
  // Due 22 minutes from the start; CTA slips it by 3 minutes once it is under 8 minutes away.
  const said = (minute: number) => T0 + (minute < 14 ? 22 : 25) * MIN;
  const { visits, pending } = play(30, minute => (minute < 25 ? [train(said(minute))] : []));

  it('is saved once, as arrived, at the time it dropped off the list', () => {
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ outcome: 'arrived', stop: '40570', route: 'Blue', dir: '5', vehicle: '112' });
    expect(visits[0].arrivedAt).toBe(T0 + 25 * MIN);
    expect(pending).toEqual({});
  });

  it('keeps what CTA said at each distance', () => {
    const errors = visits[0].etas.map(eta => (eta === null ? null : (visits[0].arrivedAt! - eta) / MIN));
    expect(Object.fromEntries(HORIZONS_MIN.map((minutes, i) => [minutes, errors[i]]))).toEqual({ 20: 3, 15: 3, 10: 3, 5: 0, 2: 0 });
  });

  it('keeps when it was first tracked live, once it is followed at 21 minutes', () => {
    expect(visits[0].liveSince).toBe(T0 + 1 * MIN);
  });
});

it('leaves out the distances a vehicle was never listed at', () => {
  const { visits } = play(12, minute => (minute < 7 ? [bus(T0 + 7 * MIN)] : []));
  expect(visits[0].etas).toEqual([null, null, null, T0 + 7 * MIN, T0 + 7 * MIN]);
});

it('does not end a visit over a single answer that leaves the vehicle out', () => {
  const { visits } = play(12, minute => (minute === 3 || minute >= 8 ? [] : [train(T0 + 8 * MIN)]));
  expect(visits).toHaveLength(1);
  expect(visits[0].arrivedAt).toBe(T0 + 8 * MIN);
});

it('calls a live vehicle that drops off well before its time vanished', () => {
  const { visits } = play(6, minute => (minute < 3 ? [bus(T0 + 14 * MIN)] : []));
  expect(visits).toHaveLength(1);
  expect(visits[0]).toMatchObject({ outcome: 'vanished', arrivedAt: null, lastEta: T0 + 14 * MIN });
});

it('does not claim a timetable-only train came', () => {
  const { visits } = play(6, minute => (minute < 3 ? [train(T0 + 3 * MIN, { live: false })] : []));
  expect(visits[0]).toMatchObject({ outcome: 'scheduled', arrivedAt: null, liveSince: null });
});

it('marks a canceled bus canceled, whenever it drops off', () => {
  const { visits } = play(6, minute => (minute < 3 ? [bus(T0 + 3 * MIN, { canceled: minute > 0 })] : []));
  expect(visits[0]).toMatchObject({ outcome: 'canceled', arrivedAt: null });
});

it('remembers a delay CTA later took back', () => {
  const { visits } = play(6, minute => (minute < 3 ? [bus(T0 + 3 * MIN, { delayed: minute === 1 })] : []));
  expect(visits[0].delayed).toBe(true);
});

it('keeps one visit when dispatch swaps the bus on a trip', () => {
  const { visits } = play(8, minute => (minute < 5 ? [bus(T0 + 5 * MIN, { vehicle: minute < 2 ? '1722' : '8011' })] : []));
  expect(visits).toHaveLength(1);
  expect(visits[0].vehicle).toBe('8011');
});

it('starts a new visit when the same run is listed for its next trip', () => {
  const { visits, pending } = play(80, minute => [train(minute < 3 ? T0 + 3 * MIN : T0 + 95 * MIN)]);
  expect(visits).toHaveLength(1);
  expect(visits[0]).toMatchObject({ outcome: 'arrived', arrivedAt: T0 + 3 * MIN });
  expect(Object.values(pending).map(p => p.eta)).toEqual([T0 + 95 * MIN]);
});

it('follows the first of two listings of one run at a Loop station', () => {
  const { pending } = play(0, () => [train(T0 + 30 * MIN), train(T0 + 4 * MIN)]);
  expect(Object.values(pending).map(p => p.eta)).toEqual([T0 + 4 * MIN]);
});

it('follows a vehicle only once it is within reach of the first distance', () => {
  const { pending } = play(0, () => [train(T0 + 40 * MIN), bus(T0 + 20 * MIN)]);
  expect(Object.values(pending).map(p => p.route)).toEqual(['77']);
});

describe('when CTA does not answer', () => {
  it('waits a couple of minutes for the stop', () => {
    const { visits } = play(9, minute => (minute === 2 || minute === 3 ? null : minute < 6 ? [train(T0 + 6 * MIN)] : []));
    expect(visits).toHaveLength(1);
    expect(visits[0].outcome).toBe('arrived');
  });

  it('drops a vehicle it lost sight of for longer, rather than guess when it came', () => {
    const { visits, pending } = play(12, minute => (minute < 3 ? [train(T0 + 5 * MIN)] : minute < 9 ? null : []));
    expect(visits).toEqual([]);
    expect(pending).toEqual({});
  });
});
