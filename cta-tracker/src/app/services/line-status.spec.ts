import { describe, expect, it } from 'vitest';
import {
  GtfsFeed, GtfsTripUpdate, GtfsVehicle, TrainPositionsResponse, byDirection, canceledTrips, crowdingByVehicle,
  crowdingFor, crowdingSummary, trainsOnLine, tripStart, tripsSkippingStops, vehicleKey
} from './line-status';

const header = { version: '2.0', timestamp: 0 };
const now = new Date(2026, 11, 6, 8, 0);

describe('crowdingFor', () => {
  it('puts occupancy in a rider\'s words', () => {
    expect(crowdingFor('MANY_SEATS_AVAILABLE')).toEqual({ level: 'seats', label: 'Seats open' });
    expect(crowdingFor('EMPTY')?.level).toBe('seats');
    expect(crowdingFor('FEW_SEATS_AVAILABLE')?.level).toBe('few-seats');
    expect(crowdingFor('STANDING_ROOM_ONLY')?.level).toBe('standing');
    expect(crowdingFor('CRUSHED_STANDING_ROOM_ONLY')?.level).toBe('full');
    expect(crowdingFor('FULL')?.level).toBe('full');
  });

  it('says nothing when the feed has nothing to say', () => {
    expect(crowdingFor('NO_DATA_AVAILABLE')).toBeNull();
    expect(crowdingFor('NOT_BOARDABLE')).toBeNull();
    expect(crowdingFor(undefined)).toBeNull();
  });
});

describe('vehicleKey', () => {
  it('drops zero padding so 0812 and 812 match', () => {
    expect(vehicleKey('0812')).toBe('812');
    expect(vehicleKey('812')).toBe('812');
    expect(vehicleKey('0')).toBe('0');
    expect(vehicleKey(undefined)).toBe('');
  });
});

describe('trainsOnLine', () => {
  const positions: TrainPositionsResponse = {
    ctatt: {
      errCd: '0', errNm: null,
      route: [{
        '@name': 'red',
        train: [
          { rn: '801', destNm: 'Howard', trDr: '1', nextStaNm: 'Belmont', isApp: '1', isDly: '0' },
          { rn: '902', destNm: '95th/Dan Ryan', trDr: '5', nextStaNm: 'Roosevelt', isApp: '0', isDly: '1' }
        ]
      }]
    }
  };

  it('lists each train with crowding matched by run', () => {
    const feed: GtfsFeed<GtfsVehicle> = {
      header,
      entities: [{ id: 'a', vehicle: { label: '0801' }, occupancyStatus: 'STANDING_ROOM_ONLY' }]
    };
    const trains = trainsOnLine(positions, crowdingByVehicle(feed));
    expect(trains).toEqual([
      { run: '801', destination: 'Howard', nextStation: 'Belmont', direction: '1', approaching: true, delayed: false,
        crowding: { level: 'standing', label: 'Standing room' } },
      { run: '902', destination: '95th/Dan Ryan', nextStation: 'Roosevelt', direction: '5', approaching: false, delayed: true,
        crowding: null }
    ]);
  });

  it('reads a lone route or train sent as an object, and an empty line', () => {
    const lone = { ctatt: { errCd: '0', errNm: null, route: { '@name': 'y', train: { rn: '501', destNm: 'Skokie', trDr: '1', nextStaNm: 'Oakton', isApp: '0', isDly: '0' } } } };
    expect(trainsOnLine(lone, new Map())).toHaveLength(1);
    expect(trainsOnLine({ ctatt: { errCd: '0', errNm: null, route: { '@name': 'y' } } }, new Map())).toEqual([]);
    expect(trainsOnLine(undefined, new Map())).toEqual([]);
  });

  it('groups by direction, 1 before 5', () => {
    const groups = byDirection(trainsOnLine(positions, new Map()).reverse());
    expect(groups.map(g => g.direction)).toEqual(['1', '5']);
  });
});

describe('canceled trips and skipped stops', () => {
  const trip = (id: string, relationship: string, startTime: string, stops: GtfsTripUpdate['stops'] = []): GtfsTripUpdate =>
    ({ id, trip: { tripId: id, startDate: '20261206', startTime, scheduleRelationship: relationship }, stops });
  const feed: GtfsFeed<GtfsTripUpdate> = {
    header,
    entities: [
      trip('late', 'CANCELED', '09:15:00'),
      trip('soon', 'CANCELED', '08:10:00'),
      trip('gone', 'CANCELED', '06:00:00'),
      trip('far', 'CANCELED', '13:00:00'),
      trip('running', 'SCHEDULED', '07:50:00', [{ stopId: '30001', scheduleRelationship: 'SKIPPED' }]),
      trip('normal', 'SCHEDULED', '07:55:00', [{ stopId: '30002', scheduleRelationship: 'SCHEDULED' }])
    ]
  };

  it('lists canceled trips due soon, soonest first', () => {
    expect(canceledTrips(feed, now).map(t => t.tripId)).toEqual(['soon', 'late']);
  });

  it('counts running trips that skip stops', () => {
    expect(tripsSkippingStops(feed)).toBe(1);
  });

  it('reads a start time past midnight, or falls back to the first stop', () => {
    expect(tripStart(trip('x', 'CANCELED', '25:10:00'))).toEqual(new Date(2026, 11, 7, 1, 10));
    const noStart = { id: 'y', trip: {}, stops: [{ departureTime: 1796560000 }] };
    expect(tripStart(noStart)).toEqual(new Date(1796560000 * 1000));
    expect(tripStart({ id: 'z', trip: {}, stops: [] })).toBeNull();
  });
});

describe('crowdingSummary', () => {
  it('counts vehicles by level, emptiest first', () => {
    const summary = crowdingSummary([crowdingFor('FULL')!, crowdingFor('EMPTY')!, crowdingFor('MANY_SEATS_AVAILABLE')!]);
    expect(summary).toEqual([
      { level: 'seats', label: 'Seats open', count: 2 },
      { level: 'full', label: 'Packed', count: 1 }
    ]);
  });
});
