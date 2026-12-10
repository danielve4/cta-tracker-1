import { describe, expect, it } from 'vitest';
import {
  LegOption, Trip, TripLeg, clampWalk, connectionSentence, defaultTripName, isTrip, newTripId,
  noConnectionSentence, pickConnection, planFrom, plansForFirstLeg, readActiveRide, routeLabel, tripRoutes,
  splitFavorites, transferWalk, walkMinutesFor, withWalk, RIDE_EXPIRY_MS, boardsNow, samePass, waitIsOver, waitingOption, stillToBoard, NOT_AT_STOP_MS
} from './trip';

const MIN = 60_000;
const T0 = new Date(2026, 11, 7, 21, 0).getTime();

const bus: TripLeg = {
  mode: 'bus', route: '22', direction: 'Northbound',
  boardId: '1850', boardName: 'Clark & Division', alightId: '1860', alightName: 'Clark & Belmont'
};
const train: TripLeg = {
  mode: 'train', route: 'Brn', direction: '',
  boardId: '41320', boardName: 'Belmont', alightId: '40380', alightName: 'Clark/Lake'
};
const trip: Trip = { type: 'trip', id: 't1', name: 'Home', legs: [bus, train] };

function option(vehicleId: string, board: number, alight: number, extra: Partial<LegOption> = {}): LegOption {
  return {
    vehicleId, boardEpochMs: T0 + board * MIN, alightEpochMs: T0 + alight * MIN,
    status: '', headsign: '', scheduled: false, ...extra
  };
}

describe('storage', () => {
  it('reads trips out of the favorites list and leaves the stops', () => {
    const stop = { route: '22', stopId: 1850, stopName: 'Clark & Division', direction: 'Northbound' };
    const { stops, trips } = splitFavorites([stop, trip, { type: 'trip', id: 'broken', legs: [] }, null]);
    expect(stops).toEqual([stop]);
    expect(trips).toEqual([trip]);
  });

  it('treats anything that is not a list as empty', () => {
    expect(splitFavorites(undefined)).toEqual({ stops: [], trips: [] });
  });

  it('only calls a whole trip a trip', () => {
    expect(isTrip(trip)).toBe(true);
    expect(isTrip({ ...trip, legs: [{ ...bus, alightId: '' }] })).toBe(false);
    expect(isTrip({ ...trip, id: '' })).toBe(false);
  });

  it('makes distinct ids', () => {
    expect(newTripId(1, 0.1)).not.toBe(newTripId(1, 0.2));
  });

  it('names a trip by where it starts and ends', () => {
    expect(defaultTripName(trip.legs)).toBe('Clark & Division to Clark/Lake');
  });

  it('labels a bus by its number and a train by its line', () => {
    expect(routeLabel(bus)).toBe('#22 bus');
    expect(routeLabel(train)).toBe('Brown Line');
  });

  it('lists what a trip rides, in order', () => {
    expect(tripRoutes(trip)).toBe('#22 bus, then Brown Line');
    expect(tripRoutes({ legs: [train] })).toBe('Brown Line');
  });
});

describe('walking', () => {
  it('pads the straight line for streets and adds a minute for a platform', () => {
    // 1000 ft x 1.3 = 1300 ft, five minutes at 264 ft a minute.
    expect(walkMinutesFor(1000, 'bus')).toBe(5);
    expect(walkMinutesFor(1000, 'train')).toBe(6);
  });

  it('never says zero, and guesses when the distance is unknown', () => {
    expect(walkMinutesFor(0, 'bus')).toBe(1);
    expect(walkMinutesFor(NaN, 'bus')).toBe(3);
  });

  it("prefers the rider's own walk", () => {
    expect(transferWalk(trip, 0, 4)).toBe(4);
    expect(transferWalk(withWalk(trip, 0, 7), 0, 4)).toBe(7);
    expect(transferWalk(withWalk(withWalk(trip, 0, 7), 0, null), 0, 4)).toBe(4);
  });

  it('keeps a walk in range', () => {
    expect(clampWalk(-2)).toBe(0);
    expect(clampWalk(99)).toBe(30);
  });
});

describe('connections', () => {
  it('takes the first vehicle that leaves at least a minute after the rider gets there', () => {
    const ready = T0 + 10 * MIN;
    const picked = pickConnection(ready, [option('b', 15, 30), option('a', 10.5, 25), option('c', 12, 28)]);
    expect(picked?.option.vehicleId).toBe('c');
    expect(picked?.marginMinutes).toBe(2);
    expect(picked?.confidence).toBe('tight');
  });

  it('calls three minutes or more likely', () => {
    expect(pickConnection(T0, [option('a', 3, 10)])?.confidence).toBe('likely');
  });

  it('never calls a train from the timetable likely', () => {
    expect(pickConnection(T0, [option('a', 8, 10, { scheduled: true })])?.confidence).toBe('tight');
  });

  it('has nothing when nothing listed can be made', () => {
    expect(pickConnection(T0, [option('a', 0.5, 9)])).toBeNull();
    expect(pickConnection(NaN, [option('a', 5, 9)])).toBeNull();
  });

  it('chains a ride, a walk and a connection to an arrival', () => {
    const plan = planFrom(0, T0, [[option('bus1', 2, 12)], [option('brn1', 14, 30), option('brn2', 18, 34)]], [3]);
    // Off the bus at 12, walk 3, ready at 15: the 14 is gone, the 18 has 3 to spare.
    expect(plan.connections.map(c => c?.option.vehicleId)).toEqual(['bus1', 'brn2']);
    expect(plan.connections[1]?.confidence).toBe('likely');
    expect(plan.arrivalEpochMs).toBe(T0 + 34 * MIN);
  });

  it('stops timing at the first leg with nothing listed', () => {
    const plan = planFrom(0, T0, [[option('bus1', 2, 12)], [option('brn1', 14, 30)]], [3]);
    expect(plan.connections[1]).toBeNull();
    expect(plan.arrivalEpochMs).toBeNaN();
    expect(plan.stuckLeg).toBe(1);
    expect(plan.stuckReadyAtMs).toBe(T0 + 15 * MIN);
  });

  it('works out the rest of the trip for each vehicle on the first leg', () => {
    const plans = plansForFirstLeg(
      [[option('bus2', 8, 18), option('bus1', 2, 12)], [option('brn1', 17, 30), option('brn2', 25, 40)]], [3]);
    expect(plans.map(p => p.option.vehicleId)).toEqual(['bus1', 'bus2']);
    expect(plans.map(p => p.rest.connections[0]?.option.vehicleId)).toEqual(['brn1', 'brn2']);
    expect(plans[1].rest.arrivalEpochMs).toBe(T0 + 40 * MIN);
  });

  it('gives a one-leg trip its arrival straight from the ride', () => {
    const plans = plansForFirstLeg([[option('bus1', 2, 12)]], []);
    expect(plans[0].rest.arrivalEpochMs).toBe(T0 + 12 * MIN);
  });
});

describe('the ride under way', () => {
  const ride = { tripId: 't1', legIndex: 0, vehicleId: '8123', startedAt: T0 };

  it('reads a saved ride for this trip', () => {
    expect(readActiveRide(JSON.stringify(ride), 't1', T0 + MIN)).toEqual(ride);
  });

  it('ignores another trip, an old ride and junk', () => {
    expect(readActiveRide(JSON.stringify(ride), 't2', T0)).toBeNull();
    expect(readActiveRide(JSON.stringify(ride), 't1', T0 + RIDE_EXPIRY_MS + 1)).toBeNull();
    expect(readActiveRide('{', 't1', T0)).toBeNull();
    expect(readActiveRide(null, 't1', T0)).toBeNull();
  });
});

describe('wording', () => {
  it('says which vehicle to catch, how sure and how much time there is', () => {
    const connection = { option: option('brn2', 18, 34), marginMinutes: 3, confidence: 'likely' as const };
    expect(connectionSentence(train, connection)).toBe('Catch the 9:18 PM Brown Line at Belmont, likely, 3 min to spare.');
  });

  it('says when nothing is listed yet', () => {
    expect(noConnectionSentence(train, T0 + 15 * MIN)).toBe('No Brown Line at Belmont you can make is listed yet. You get there about 9:15 PM.');
  });
});

describe('transfer walks', () => {
  it('works each walk out from the saved distance, or takes the rider\'s own', async () => {
    const { tripWalks, ownWalk } = await import('./trip');
    expect(tripWalks({ ...trip, transferFeet: [1000] })).toEqual([6]);
    expect(tripWalks({ ...trip })).toEqual([3]);
    const own = withWalk(trip, 0, 2);
    expect(tripWalks(own)).toEqual([2]);
    expect(ownWalk(own, 0)).toBe(true);
    expect(ownWalk(trip, 0)).toBe(false);
  });
});

describe('the story at the top', () => {
  const options = [[option('bus1', 4, 12)], [option('brn1', 14, 30), option('brn2', 18, 34)]];

  it('before boarding: the next ride, where it gets off, the walk, the connection and the arrival', async () => {
    const { tripStory } = await import('./trip');
    const story = tripStory(trip, options, [3], null, null, T0);
    expect(story.lead).toBe('Next #22 bus at Clark & Division in 4 min, 9:04 PM.');
    expect(story.lines).toEqual([
      'Off at Clark & Belmont 9:12 PM.',
      'Walk 3 min to Belmont.',
      'Catch the 9:18 PM Brown Line at Belmont, likely, 3 min to spare.',
      'Arrive at Clark/Lake 9:34 PM.'
    ]);
    expect(story.nextLeg).toBe(0);
  });

  it('on the bus: stops to go, then the connection from when it gets there', async () => {
    const { tripStory } = await import('./trip');
    const ride = { tripId: 't1', legIndex: 0, vehicleId: 'bus1', startedAt: T0 };
    const story = tripStory(trip, options, [3], ride, { stopsLeft: 2, alightEpochMs: T0 + 10 * MIN }, T0 + 5 * MIN);
    expect(story.lead).toBe('Off at Clark & Belmont in 2 stops, 9:10 PM.');
    // Ready at 9:13: the 9:14 has one minute to spare.
    expect(story.lines[1]).toBe('Catch the 9:14 PM Brown Line at Belmont, tight, 1 min to spare.');
    expect(story.arrivalEpochMs).toBe(T0 + 30 * MIN);
    expect(story.nextLeg).toBe(1);
  });

  it('off the bus: the walk leads, timed from now if the rider is running late', async () => {
    const { tripStory } = await import('./trip');
    const ride = { tripId: 't1', legIndex: 0, vehicleId: 'bus1', startedAt: T0, alightedAt: T0 + 10 * MIN };
    const story = tripStory(trip, options, [3], ride, null, T0 + 15 * MIN);
    expect(story.lead).toBe('Walk 3 min to Belmont.');
    expect(story.lines[0]).toBe('Catch the 9:18 PM Brown Line at Belmont, likely, 3 min to spare.');
  });

  it('says so when CTA has not answered for the vehicle yet, and when the trip is over', async () => {
    const { tripStory } = await import('./trip');
    const riding = { tripId: 't1', legIndex: 1, vehicleId: '401', startedAt: T0 };
    expect(tripStory(trip, options, [3], riding, null, T0).lead).toBe('On the Brown Line, run #401. Waiting on CTA for where it is.');
    const done = tripStory(trip, options, [3], { ...riding, alightedAt: T0 + 30 * MIN }, null, T0 + 31 * MIN);
    expect(done.done).toBe(true);
    expect(done.lead).toBe('You made it to Clark/Lake, 9:30 PM.');
  });

  it('on the last ride: no lead, since the arrival and the stops left already show', async () => {
    const { tripStory } = await import('./trip');
    const riding = { tripId: 't1', legIndex: 1, vehicleId: '401', startedAt: T0 };
    const story = tripStory(trip, options, [3], riding, { stopsLeft: 11, alightEpochMs: T0 + 30 * MIN }, T0);
    expect(story.lead).toBe('');
    expect(story.arrivalEpochMs).toBe(T0 + 30 * MIN);
  });

  it('says when nothing listed reaches the alight stop', async () => {
    const { tripStory } = await import('./trip');
    expect(tripStory(trip, [[], []], [3], null, null, T0).lead)
      .toBe('No #22 bus listed at Clark & Division that gets to Clark & Belmont yet.');
  });

  it('waiting for a vehicle that is not at the stop yet: the wait leads, then the ride and the rest', async () => {
    const { tripStory } = await import('./trip');
    const ride = { tripId: 't1', legIndex: 0, vehicleId: 'bus1', startedAt: T0, waiting: true, boardAt: T0 + 4 * MIN };
    const story = tripStory(trip, options, [3], ride, null, T0);
    expect(story.lead).toBe('Waiting for the 9:04 PM #22 bus at Clark & Division, in 4 min.');
    expect(story.lines).toEqual([
      'Off at Clark & Belmont 9:12 PM.',
      'Walk 3 min to Belmont.',
      'Catch the 9:18 PM Brown Line at Belmont, likely, 3 min to spare.',
      'Arrive at Clark/Lake 9:34 PM.'
    ]);
    expect(story.done).toBe(false);
    expect(story.nextLeg).toBe(0);
    expect(tripStory(trip, options, [3], ride, null, T0 + 3.5 * MIN).lead)
      .toBe('The 9:04 PM #22 bus you are waiting for is due at Clark & Division.');
  });
});

describe('waiting for a vehicle', () => {
  it('goes back to waiting when following the vehicle shows the boarding stop still ahead', () => {
    // Dani on Dec 9: run 227 marked as ridden at California while it was still at Irving Park.
    expect(stillToBoard({ stopsLeft: 8, alightEpochMs: T0 + 30 * MIN, boardEpochMs: T0 + 9 * MIN }, T0)).toBe(T0 + 9 * MIN);
    // At the stop or about to be: a ride that has just begun stays begun.
    expect(stillToBoard({ stopsLeft: 8, alightEpochMs: T0 + 30 * MIN, boardEpochMs: T0 + NOT_AT_STOP_MS }, T0)).toBeNull();
    expect(stillToBoard({ stopsLeft: 8, alightEpochMs: T0 + 30 * MIN }, T0)).toBeNull();
    expect(stillToBoard(null, T0)).toBeNull();
  });

  it('boards now only when the vehicle is due or about a minute out', () => {
    expect(boardsNow(option('a', 9, 20), T0)).toBe(false);
    expect(boardsNow(option('a', 1, 20), T0)).toBe(true);
    expect(boardsNow(option('a', 5, 20, { status: 'due' }), T0)).toBe(true);
    expect(boardsNow(option('a', NaN, 20), T0)).toBe(true);
  });

  it('is over once the stop stops listing the vehicle and its time has come, never while it is listed', () => {
    expect(waitIsOver(true, T0, T0 + 5 * MIN)).toBe(false);
    expect(waitIsOver(false, T0 + 9 * MIN, T0)).toBe(false);
    expect(waitIsOver(false, T0 + 9 * MIN, T0 + 8.5 * MIN)).toBe(true);
    expect(waitIsOver(false, undefined, T0)).toBe(true);
  });

  it('tells a later trip of the same run from the pass being waited for', () => {
    expect(samePass(T0 + 12 * MIN, T0 + 9 * MIN)).toBe(true);
    expect(samePass(T0 + 8 * MIN, T0 + 9 * MIN)).toBe(true);
    // Run 412 went by Southport at 3:20 and was listed there again for 4:13, its next trip.
    expect(samePass(T0 + 62 * MIN, T0 + 9 * MIN)).toBe(false);
    expect(samePass(T0 + 62 * MIN, undefined)).toBe(true);
    const ride = { tripId: 't1', legIndex: 0, vehicleId: '412', startedAt: T0, waiting: true, boardAt: T0 + 9 * MIN };
    expect(waitingOption(ride, [option('412', 62, NaN)]).boardEpochMs).toBe(T0 + 9 * MIN);
  });

  it('keeps the picked vehicle as last known when it drops out of the list', () => {
    const ride = { tripId: 't1', legIndex: 0, vehicleId: 'bus2', startedAt: T0, waiting: true, boardAt: T0 + 6 * MIN };
    expect(waitingOption(ride, [option('bus2', 7, 15)]).boardEpochMs).toBe(T0 + 7 * MIN);
    const kept = waitingOption(ride, [option('bus1', 4, 12)]);
    expect(kept.vehicleId).toBe('bus2');
    expect(kept.boardEpochMs).toBe(T0 + 6 * MIN);
    expect(kept.alightEpochMs).toBeNaN();
  });
});
