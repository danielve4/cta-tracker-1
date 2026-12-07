import { describe, expect, it } from 'vitest';
import type { CTAComprehensiveData } from '../../trainResponse';
import { busCandidates, busListKey, nearbyConnections, trainCandidates } from './trip-candidates';

// A small made-up grid near the Loop: one degree of latitude is about 364,000 ft.
const BASE = { lat: 41.885, lon: -87.63 };
const north = (feet: number) => BASE.lat + feet / 364_000;

const data: CTAComprehensiveData = {
  lines: [],
  lastUpdated: '',
  stations: {
    '1': { name: 'Near', latitude: north(500), longitude: BASE.lon },
    '2': { name: 'Far', latitude: north(5000), longitude: BASE.lon },
    '3': { name: 'Nearer', latitude: north(200), longitude: BASE.lon }
  },
  stopSequences: {
    'Blue Line': { line: 'Blue Line', stops: ['1', '2'] },
    'Brown Line': { line: 'Brown Line', stops: ['3', '1', '3'] }
  }
};

describe('trip connections', () => {
  it('lists each station once per line it serves', () => {
    const stops = trainCandidates(data);
    expect(stops.map(s => `${s.route}:${s.stopId}`)).toEqual(['Blue:1', 'Blue:2', 'Brn:3', 'Brn:1']);
  });

  it('reads the route and direction from a saved stop list key', () => {
    expect(busListKey('busroutestops?route=22&direction=Northbound')).toEqual({ route: '22', direction: 'Northbound' });
    expect(busListKey('savedAt:busroutestops?route=22&direction=Northbound')).toBeNull();
    expect(busListKey('busroutestops?route=22')).toBeNull();
  });

  it('reads the stops of every saved list and skips junk', () => {
    const stops = busCandidates([
      { key: 'busroutestops?route=22&direction=Northbound', value: JSON.stringify({ stops: [{ stpid: '10', stpnm: 'A', lat: north(300), lon: BASE.lon }] }) },
      { key: 'busroutestops?route=36&direction=Southbound', value: '{' },
      { key: 'traindata', value: '{}' }
    ]);
    expect(stops).toEqual([{ mode: 'bus', route: '22', direction: 'Northbound', stopId: '10', stopName: 'A', lat: north(300), lon: BASE.lon }]);
  });

  it('keeps the nearest stop of each route within a walk, nearest first, not the route being ridden', () => {
    const bus = busCandidates([
      { key: 'busroutestops?route=22&direction=Northbound', value: JSON.stringify({ stops: [
        { stpid: '10', stpnm: 'A', lat: north(300), lon: BASE.lon },
        { stpid: '11', stpnm: 'B', lat: north(900), lon: BASE.lon }
      ] }) },
      { key: 'busroutestops?route=36&direction=Northbound', value: JSON.stringify({ stops: [
        { stpid: '20', stpnm: 'C', lat: north(800), lon: BASE.lon }
      ] }) }
    ]);
    const near = nearbyConnections(BASE, [...trainCandidates(data), ...bus], { mode: 'bus', route: '36', direction: 'Northbound' });
    expect(near.map(c => `${c.mode}:${c.route}:${c.stopId}`)).toEqual(['train:Brn:3', 'bus:22:10', 'train:Blue:1']);
    expect(near[0].walkMinutes).toBe(2);
  });

  it('leaves out the train line being ridden', () => {
    const near = nearbyConnections(BASE, trainCandidates(data), { mode: 'train', route: 'Brn', direction: '' });
    expect(near.map(c => c.route)).toEqual(['Blue']);
  });
});
