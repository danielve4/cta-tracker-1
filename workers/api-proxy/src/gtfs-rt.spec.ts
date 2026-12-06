import { describe, expect, it } from 'vitest';
import { decodeFeed } from './gtfs-rt';
import { feed, float, int, msg, str } from './gtfs-rt.test-helpers';

const redTrain = msg(2, [
  ...str(1, 'e1'),
  ...msg(4, [
    ...msg(1, [...str(1, 'T1'), ...str(5, 'Red')]),
    ...msg(2, [...float(1, 41.9), ...float(2, -87.6), ...float(3, 90)]),
    ...msg(8, [...str(1, '810'), ...str(2, '810')]),
    ...int(9, 3),
    ...int(5, 1765000001)
  ])
]);
const blueTrain = msg(2, [...str(1, 'e2'), ...msg(4, [...msg(1, [...str(5, 'Blue')])])]);
const canceledBus = msg(2, [
  ...str(1, 'e3'),
  ...msg(3, [
    ...msg(1, [...str(1, 'TR'), ...str(5, '22'), ...int(4, 3)]),
    ...int(5, -120),
    ...msg(2, [...int(1, 4), ...str(4, '1917'), ...msg(2, [...int(1, -30), ...int(2, 1765000500)]), ...int(5, 1)])
  ])
]);
const redReroute = msg(2, [
  ...str(1, 'e4'),
  ...msg(5, [
    ...msg(1, [...int(1, 100), ...int(2, 200)]),
    ...msg(5, [...str(2, 'Red')]),
    ...int(7, 4),
    ...msg(10, [...msg(1, [...str(1, 'Reroute'), ...str(2, 'en')])])
  ])
]);
const sample = feed(redTrain, blueTrain, canceledBus, redReroute);

describe('decodeFeed', () => {
  it('reads the header', () => {
    expect(decodeFeed(sample, 'vehicles').header).toEqual({ version: '2.0', timestamp: 1765000000 });
  });

  it('reads vehicles, crowding included, for the routes asked for', () => {
    const { entities } = decodeFeed(sample, 'vehicles', new Set(['Red']));
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      trip: { tripId: 'T1', routeId: 'Red' },
      bearing: 90,
      vehicle: { id: '810', label: '810' },
      occupancyStatus: 'STANDING_ROOM_ONLY',
      timestamp: 1765000001
    });
    expect(entities[0].lat).toBeCloseTo(41.9, 4);
    expect(entities[0].lon).toBeCloseTo(-87.6, 4);
  });

  it('keeps every route when none are asked for', () => {
    expect(decodeFeed(sample, 'vehicles').entities).toHaveLength(2);
  });

  it('reads canceled trips, skipped stops and negative delays', () => {
    const { entities } = decodeFeed(sample, 'trips');
    expect(entities).toEqual([
      {
        id: 'e3',
        trip: { tripId: 'TR', routeId: '22', scheduleRelationship: 'CANCELED' },
        stops: [{ stopSequence: 4, stopId: '1917', arrivalTime: 1765000500, arrivalDelay: -30, scheduleRelationship: 'SKIPPED' }],
        delay: -120
      }
    ]);
  });

  it('keeps alerts that name a route asked for', () => {
    expect(decodeFeed(sample, 'alerts', new Set(['Blue'])).entities).toEqual([]);
    expect(decodeFeed(sample, 'alerts', new Set(['Red'])).entities).toEqual([
      { id: 'e4', activePeriods: [{ start: 100, end: 200 }], routeIds: ['Red'], stopIds: [], effect: 'DETOUR', header: 'Reroute' }
    ]);
  });

  it('throws on a body that is not a feed', () => {
    expect(() => decodeFeed(new Uint8Array([0x0a, 0x50, 0x01]), 'vehicles')).toThrow();
  });
});
