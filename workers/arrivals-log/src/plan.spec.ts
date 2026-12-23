import { describe, expect, it } from 'vitest';
import { busBatches, busCalls, spread, trainBatches } from './plan';

const stop = (seq: number, stpid: string) => ({ seq, typ: 'S', stpid });
const run = (rtdir: string, prefix: string, count: number, extra = {}) => ({
  pid: prefix, rtdir, ...extra,
  pt: Array.from({ length: count }, (_, i) => stop(i + 1, `${prefix}${i + 1}`))
});

it('watches every station of a line, four to a call', () => {
  const data = { stopSequences: { 'Blue Line': { stops: ['1', '2', '3', '4', '5', '5'] }, 'Red Line': { stops: ['9'] } } };
  expect(trainBatches(data, 'Blue')).toEqual([
    { kind: 'train', route: 'Blue', stops: ['1', '2', '3', '4'] },
    { kind: 'train', route: 'Blue', stops: ['5'] }
  ]);
  expect(trainBatches({}, 'Blue')).toEqual([]);
});

describe('a bus route', () => {
  it('spreads stops along the longest regular pattern each way', () => {
    const data = { ptr: [
      run('Eastbound', '1', 6), run('Eastbound', '2', 20), run('Eastbound', '3', 40, { dtrid: 'detour' }),
      run('Westbound', '4', 20)
    ] };
    const batches = busBatches(data, '77', 10);
    expect(batches.map(batch => batch.stops.length)).toEqual([10, 10]);
    expect(batches[0].stops).toEqual(['22', '24', '26', '28', '210', '212', '214', '216', '218', '220']);
    expect(batches[1].stops.every(id => id.startsWith('4'))).toBe(true);
  });

  it('reads the stops in route order and skips waypoints', () => {
    const data = { ptr: [{ rtdir: 'Northbound', pt: [stop(3, 'c'), { seq: 2, typ: 'W' }, stop(1, 'a')] }] };
    expect(busBatches(data, '50', 10)).toEqual([{ kind: 'bus', route: '50', stops: ['a', 'c'] }]);
  });
});

it('asks for named stops ten to a call, each once', () => {
  const stops = Array.from({ length: 12 }, (_, i) => String(i));
  expect(busCalls([...stops, '3'], null)).toEqual([
    { kind: 'bus', route: null, stops: stops.slice(0, 10) },
    { kind: 'bus', route: null, stops: ['10', '11'] }
  ]);
  expect(busCalls([], null)).toEqual([]);
});

it('spreads evenly without repeating a stop', () => {
  const list = Array.from({ length: 13 }, (_, i) => String(i));
  const picked = spread(list, 10);
  expect(new Set(picked).size).toBe(10);
  expect(spread(['a', 'b'], 10)).toEqual(['a', 'b']);
});
