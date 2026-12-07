import { describe, expect, it } from 'vitest';
import type { Prd } from '../busResponse';
import {
  BusPattern,
  FALLBACK_STOP_LIMIT,
  busAtStops,
  fallbackWindow,
  lastHeard,
  nextWindowStart,
  patternStops,
  slimPatterns,
  stopsOf
} from './bus-follow-fallback';

function pattern(pid: number, rtdir: string, stpids: string[], extra: Partial<BusPattern> = {}): BusPattern {
  const pt = stpids.flatMap((stpid, index) => [
    { seq: index * 2 + 1, typ: 'S', stpid, stpnm: `Stop ${stpid}`, pdist: index * 1000 },
    { seq: index * 2 + 2, typ: 'W', pdist: index * 1000 + 500 }
  ]);
  return { pid, rtdir, pt, ...extra };
}

function prd(vid: string, stpid: string, prdtm: string, tmstmp = '20261206 17:22'): Prd {
  return {
    tmstmp, typ: 'A', stpnm: `Stop ${stpid}`, stpid, vid, dstp: 0, rt: '77', rtdd: '77',
    rtdir: 'Eastbound', des: 'Diversey/Lake Shore', prdtm, tablockid: '77 -408', tatripid: '1',
    dly: false, prdctdn: '4', zone: ''
  };
}

const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const stops = (list: string[]) => list.map(stpid => ({ stpid, stpnm: `Stop ${stpid}` }));

describe('stopsOf', () => {
  it('lists stops in sequence order, without waypoints or repeats', () => {
    const shuffled: BusPattern = {
      pid: 1, rtdir: 'Eastbound',
      pt: [
        { seq: 3, typ: 'S', stpid: 300, stpnm: 'C' },
        { seq: 1, typ: 'S', stpid: '100', stpnm: 'A' },
        { seq: 2, typ: 'W' },
        { seq: 4, typ: 'S', stpid: '100', stpnm: 'A again' }
      ]
    };
    expect(stopsOf(shuffled)).toEqual([{ stpid: '100', stpnm: 'A' }, { stpid: '300', stpnm: 'C' }]);
  });
});

describe('slimPatterns', () => {
  it('keeps each pattern\'s stops and drops waypoints and coordinates', () => {
    const slim = slimPatterns({ ptr: [pattern(1, 'Eastbound', ['1', '2'], { dtrid: '7' })] });
    expect(slim).toEqual({ ptr: [{ pid: 1, rtdir: 'Eastbound', dtrid: '7', pt: [
      { seq: 1, typ: 'S', stpid: '1', stpnm: 'Stop 1' },
      { seq: 3, typ: 'S', stpid: '2', stpnm: 'Stop 2' }
    ] }] });
    expect(patternStops(slim, 'Eastbound', '2').map(s => s.stpid)).toEqual(['1', '2']);
  });

  it('leaves an error answer alone', () => {
    const error = { error: [{ msg: 'No data found for parameter' }] };
    expect(slimPatterns(error)).toBe(error);
  });
});

describe('patternStops', () => {
  it('picks the pattern in the direction that serves the stop', () => {
    const response = { ptr: [pattern(1, 'Westbound', ['5', '4', '3']), pattern(2, 'Eastbound', ['1', '2', '3'])] };
    expect(patternStops(response, 'Eastbound', '3').map(s => s.stpid)).toEqual(['1', '2', '3']);
  });

  it('prefers the longest regular pattern over a short turn and a detour', () => {
    const response = {
      ptr: [
        pattern(1, 'Eastbound', ['3', '4']),
        pattern(2, 'Eastbound', ['9', '8', '7', '6', '5', '3', '4'], { dtrid: '594' }),
        pattern(3, 'Eastbound', ['1', '2', '3', '4'])
      ]
    };
    expect(patternStops(response, 'eastbound', '3').map(s => s.stpid)).toEqual(['1', '2', '3', '4']);
  });

  it('falls back to a detour pattern when no regular one serves the stop', () => {
    const response = { ptr: [pattern(1, 'Eastbound', ['1', '2']), pattern(2, 'Eastbound', ['1', '9', '2'], { dtrid: '7' })] };
    expect(patternStops(response, 'Eastbound', '9').map(s => s.stpid)).toEqual(['1', '9', '2']);
  });

  it('is empty when nothing serves the stop or the answer is an error', () => {
    expect(patternStops({ ptr: [pattern(1, 'Eastbound', ['1', '2'])] }, 'Eastbound', '9')).toEqual([]);
    expect(patternStops({ error: [{ msg: 'No data found for parameter' }] }, 'Eastbound', '1')).toEqual([]);
    expect(patternStops(undefined, 'Eastbound', '1')).toEqual([]);
  });
});

describe('fallbackWindow', () => {
  const route = stops(ids(1, 40));

  it('ends at the rider stop, ten stops long, until the bus is found', () => {
    expect(fallbackWindow(route, '25')).toEqual(ids(16, 25));
    expect(fallbackWindow(route, '25')).toHaveLength(FALLBACK_STOP_LIMIT);
  });

  it('is shorter near the start of the route', () => {
    expect(fallbackWindow(route, '3')).toEqual(ids(1, 3));
  });

  it('starts at the bus once it is found, past the rider stop if need be', () => {
    expect(fallbackWindow(route, '25', '22')).toEqual(ids(22, 31));
    expect(fallbackWindow(route, '25', '38')).toEqual(ids(38, 40));
  });

  it('ignores a bus stop that is not on the route, and is empty when the rider stop is not either', () => {
    expect(fallbackWindow(route, '25', '99')).toEqual(ids(16, 25));
    expect(fallbackWindow(route, '99')).toEqual([]);
    expect(fallbackWindow([], '25')).toEqual([]);
  });
});

describe('busAtStops', () => {
  it('keeps only this bus, one prediction per stop, in route order', () => {
    const window = ['9237', '9239', '9245'];
    const found = busAtStops([
      prd('8351', '9245', '20261206 17:34'),
      prd('1416', '9237', '20261206 17:25'),
      prd('8351', '9237', '20261206 17:30'),
      prd('8351', '9237', '20261206 18:30'),
      prd('8351', '9999', '20261206 17:31')
    ], '8351', window);
    expect(found.map(p => [p.stpid, p.prdtm])).toEqual([['9237', '20261206 17:30'], ['9245', '20261206 17:34']]);
  });

  it('is empty when the bus is not listed', () => {
    expect(busAtStops([prd('1416', '1', 'x')], '8351', ['1'])).toEqual([]);
    expect(busAtStops(undefined, '8351', ['1'])).toEqual([]);
  });
});

describe('nextWindowStart and lastHeard', () => {
  it('moves the window to the first stop the bus still has, or keeps the old start', () => {
    const found = [prd('8351', '22', 'a'), prd('8351', '23', 'b')];
    expect(nextWindowStart(found, '16')).toBe('22');
    expect(nextWindowStart([], '16')).toBe('16');
    expect(nextWindowStart([])).toBeUndefined();
  });

  it('gives the newest timestamp the bus sent', () => {
    expect(lastHeard([prd('8351', '1', 'a', '20261206 17:21'), prd('8351', '2', 'b', '20261206 17:22')]))
      .toBe('20261206 17:22');
    expect(lastHeard([])).toBe('');
  });
});
