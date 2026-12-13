import { describe, expect, it } from 'vitest';
import type { Prd } from '../busResponse';
import { busArrivalsStops, busDestinationEta, busDestinationStops, busStopShare, matchBusDestination } from './bus-destination';

function prd(fields: Partial<Prd>): Prd {
  return {
    tmstmp: '20261206 16:00', typ: 'A', stpnm: '', stpid: '1917', vid: '4154', dstp: 0, rt: '22',
    rtdd: '22', rtdir: 'Northbound', des: 'Howard', prdtm: '20261206 16:10', tablockid: '',
    tatripid: '100', dly: false, prdctdn: '10', zone: '', ...fields
  };
}

describe('busDestinationStops', () => {
  it('lists the direction stops minus the origin, once each, in the order given', () => {
    const stops = [
      { stpid: '1926', stpnm: 'Clark & Addison', lat: 0, lon: 0 },
      { stpid: '1917', stpnm: 'Clark & Diversey', lat: 0, lon: 0 },
      { stpid: '1926', stpnm: 'Clark & Addison', lat: 0, lon: 0 },
      { stpid: '1899', stpnm: 'Clark & Division (Red Line)', lat: 0, lon: 0 }
    ];
    expect(busDestinationStops(stops, 1917)).toEqual([
      { id: '1926', name: 'Clark & Addison' },
      { id: '1899', name: 'Clark & Division (Red Line)' }
    ]);
    expect(busDestinationStops(null, 1917)).toEqual([]);
  });
});

describe('matchBusDestination', () => {
  const origin = prd({});

  it('finds the same bus on the same trip at the destination', () => {
    const there = prd({ stpid: '1926', prdtm: '20261206 16:19' });
    const other = prd({ stpid: '1926', vid: '4200', prdtm: '20261206 16:12' });
    expect(matchBusDestination(origin, [other, there])).toBe(there);
  });

  it('skips the bus on its next trip and a stop it has already passed', () => {
    const nextTrip = prd({ stpid: '1926', tatripid: '101', prdtm: '20261206 17:05' });
    const behind = prd({ stpid: '1899', prdtm: '20261206 16:02' });
    expect(matchBusDestination(origin, [nextTrip])).toBeUndefined();
    expect(matchBusDestination(origin, [behind])).toBeUndefined();
  });

  it('accepts a neighbouring stop in the same minute, and the earliest when there are two', () => {
    const sameMinute = prd({ stpid: '1926', prdtm: '20261206 16:10' });
    const later = prd({ stpid: '1926', prdtm: '20261206 16:30' });
    expect(matchBusDestination(origin, [later, sameMinute])).toBe(sameMinute);
  });

  it('matches on the vehicle alone when a trip id is missing, and never another route', () => {
    expect(matchBusDestination(prd({ tatripid: '' }), [prd({ stpid: '1926', tatripid: '7', prdtm: '20261206 16:20' })]))
      .toBeDefined();
    expect(matchBusDestination(origin, [prd({ stpid: '1926', rt: '36', prdtm: '20261206 16:20' })])).toBeUndefined();
  });

  it('gives up on an unreadable time', () => {
    expect(matchBusDestination(prd({ prdtm: '' }), [prd({ stpid: '1926' })])).toBeUndefined();
  });
});

describe('busDestinationEta', () => {
  it('adds the ride to the origin arrival on the device clock', () => {
    const origin = prd({});
    const there = prd({ stpid: '1926', prdtm: '20261206 16:19' });
    expect(busDestinationEta(origin, 1_000_000, there, 'Clark & Addison', 0))
      .toEqual({ name: 'Clark & Addison', epochMs: 1_000_000 + 9 * 60_000, rideMinutes: 9 });
  });

  it('anchors a due bus to when the response landed', () => {
    const due = prd({ prdctdn: 'DUE', tmstmp: '20261206 16:09', prdtm: '20261206 16:10' });
    const there = prd({ stpid: '1926', prdtm: '20261206 16:19' });
    expect(busDestinationEta(due, NaN, there, 'x', 5_000_000))
      .toEqual({ name: 'x', epochMs: 5_000_000 + 10 * 60_000, rideMinutes: 9 });
    expect(busDestinationEta(prd({ tmstmp: '' }), NaN, there, 'x', 0)).toBeUndefined();
  });
});

describe('busStopShare', () => {
  const here = prd({ stpid: '1917', vid: '1' });
  const there = prd({ stpid: '1926', vid: '1', prdtm: '20261206 16:20' });

  it('splits one answer for two stops into each stop\'s own', () => {
    const both = { prd: [here, there] };
    expect(busStopShare(both, 1917)).toEqual({ prd: [here] });
    expect(busStopShare(both, '1926')).toEqual({ prd: [there] });
  });

  it('gives a stop with nothing coming its own error, or CTA\'s usual one', () => {
    const onlyThere = { prd: [there], error: [{ stpid: '1917', msg: 'No arrival times' }] };
    expect(busStopShare(onlyThere, 1917)).toEqual({ error: [{ stpid: '1917', msg: 'No arrival times' }] });
    expect(busStopShare(onlyThere, 1926)).toEqual({ prd: [there] });
    expect(busStopShare({ prd: [there] }, 1917)).toEqual({ error: [{ stpid: '1917', msg: 'No arrival times' }] });
  });

  it('keeps an error that names no stop for both', () => {
    const down = { error: [{ stpid: '', msg: 'Transaction limit exceeded' }] };
    expect(busStopShare(down, 1917)).toEqual(down);
    expect(busStopShare(down, 1926)).toEqual(down);
  });

  it('passes nothing through as nothing', () => {
    expect(busStopShare(undefined, 1917)).toBeUndefined();
  });
});

describe('busArrivalsStops', () => {
  it('reads the stops a bus stop arrivals request names', () => {
    expect(busArrivalsStops('https://x.dev/busstoparrivals?stopId=1,22,333')).toEqual(['1', '22', '333']);
    expect(busArrivalsStops('https://x.dev/busfollow?vehicleId=1')).toBeNull();
    expect(busArrivalsStops('https://x.dev/busstoparrivals?stopId=1&top=3')).toBeNull();
  });
});
