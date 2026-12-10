import { describe, expect, it } from 'vitest';
import { BusPattern } from './bus-follow-fallback';
import {
  DEFAULT_STOP_ORDER,
  busRouteOrder,
  compareNames,
  mergeRun,
  parseStopOrder,
  sortStops
} from './stop-order';

interface Stop {
  id: string;
  name: string;
}

const stops: Stop[] = [
  { id: 'a', name: 'Western' },
  { id: 'b', name: '35th/Archer' },
  { id: 'c', name: 'Ashland' },
  { id: 'd', name: '111th' },
  { id: 'e', name: '18th' }
];
const id = (s: Stop) => s.id;
const name = (s: Stop) => s.name;
const ids = (list: Stop[]) => list.map(id).join('');

function pattern(pid: number, rtdir: string, stopIds: string[], dtrid?: string): BusPattern {
  return {
    pid,
    rtdir,
    dtrid,
    pt: stopIds.map((stpid, index) => ({ seq: index + 1, typ: 'S', stpid, stpnm: stpid }) as never)
  };
}

describe('parseStopOrder', () => {
  it('falls back to route order for nothing saved or anything unreadable', () => {
    expect(parseStopOrder(null)).toEqual(DEFAULT_STOP_ORDER);
    expect(parseStopOrder('not json')).toEqual(DEFAULT_STOP_ORDER);
    expect(parseStopOrder('{"by":"height"}')).toEqual({ by: 'route', reversed: false });
  });

  it('reads a saved choice', () => {
    expect(parseStopOrder('{"by":"name","reversed":true}')).toEqual({ by: 'name', reversed: true });
  });
});

describe('compareNames', () => {
  it('puts numbers in order by value', () => {
    expect(['111th', '35th/Archer', '18th'].sort(compareNames)).toEqual(['18th', '35th/Archer', '111th']);
  });
});

describe('sortStops', () => {
  it('sorts by name, A to Z and Z to A', () => {
    expect(ids(sortStops(stops, { by: 'name', reversed: false }, id, name))).toBe('ebdca');
    expect(ids(sortStops(stops, { by: 'name', reversed: true }, id, name))).toBe('acdbe');
  });

  it('keeps the list order as the route when no route order is given', () => {
    expect(ids(sortStops(stops, { by: 'route', reversed: false }, id, name))).toBe('abcde');
    expect(ids(sortStops(stops, { by: 'route', reversed: true }, id, name))).toBe('edcba');
  });

  it('follows the route order and keeps stops it does not list at the end', () => {
    const order = ['d', 'b', 'a', 'c'];
    expect(ids(sortStops(stops, { by: 'route', reversed: false }, id, name, order))).toBe('dbace');
    expect(ids(sortStops(stops, { by: 'route', reversed: true }, id, name, order))).toBe('ecabd');
  });

  it('does not change the list it is given', () => {
    sortStops(stops, { by: 'name', reversed: true }, id, name);
    expect(ids(stops)).toBe('abcde');
  });
});

describe('mergeRun', () => {
  it('puts a run that rejoins the line just before where it rejoins', () => {
    const line = ['1', '2', '5', '6'];
    mergeRun(line, ['2', '3', '4', '5']);
    expect(line).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('puts stops before every known stop at the start, and past the last at the end', () => {
    const line = ['3', '4'];
    mergeRun(line, ['1', '2', '3', '4', '5']);
    expect(line).toEqual(['1', '2', '3', '4', '5']);
  });
});

describe('busRouteOrder', () => {
  it('merges the direction\'s regular patterns and leaves out detours and the other direction', () => {
    const response = {
      ptr: [
        pattern(1, 'Northbound', ['s2', 's3', 's4']),
        pattern(2, 'Northbound', ['s1', 's2', 's3', 's4', 's5', 's6']),
        pattern(3, 'Northbound', ['s1', 'x', 's6'], 'D1'),
        pattern(4, 'Southbound', ['s6', 's5', 's4']),
        pattern(5, 'Northbound', ['s6', 's7'])
      ]
    };
    expect(busRouteOrder(response, 'Northbound')).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7']);
    expect(busRouteOrder(response, 'northbound ')).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7']);
    expect(busRouteOrder(response, 'Southbound')).toEqual(['s6', 's5', 's4']);
  });

  it('gives nothing when there are no patterns', () => {
    expect(busRouteOrder(null, 'Northbound')).toEqual([]);
    expect(busRouteOrder({ ptr: [] }, 'Northbound')).toEqual([]);
  });
});
