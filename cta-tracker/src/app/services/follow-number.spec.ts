import { describe, expect, it } from 'vitest';
import {
  destinationState, followCommands, looksLikeCarNumber, notFoundWords, readVehicleNumber, stopsAhead, stopsBeforeWords
} from './follow-number';

describe('readVehicleNumber', () => {
  it('keeps the digits of a bus number', () => {
    expect(readVehicleNumber('bus', '4381')).toBe('4381');
    expect(readVehicleNumber('bus', ' #4381 ')).toBe('4381');
    expect(readVehicleNumber('bus', 'Bus 08867')).toBe('8867');
  });

  it('pads a run number to three digits, as Train Tracker wants', () => {
    expect(readVehicleNumber('train', '15')).toBe('015');
    expect(readVehicleNumber('train', 'Run 842')).toBe('842');
    expect(readVehicleNumber('train', '1225')).toBe('1225');
  });

  it('has nothing to follow without a number', () => {
    expect(readVehicleNumber('bus', '')).toBeNull();
    expect(readVehicleNumber('bus', '000')).toBeNull();
    expect(readVehicleNumber('train', 'abc')).toBeNull();
    expect(readVehicleNumber('train', '0')).toBeNull();
    expect(readVehicleNumber('bus', '1234567')).toBeNull();
  });
});

describe('looksLikeCarNumber', () => {
  it('flags four digits but not the Holiday Train', () => {
    expect(looksLikeCarNumber('5412')).toBe(true);
    expect(looksLikeCarNumber('1225')).toBe(false);
    expect(looksLikeCarNumber('842')).toBe(false);
  });
});

describe('followCommands and notFoundWords', () => {
  it('opens the right follow screen', () => {
    expect(followCommands('bus', '4381')).toEqual(['/follow', '4381']);
    expect(followCommands('train', '842')).toEqual(['/train-follow', '842']);
  });

  it('says where the right number is', () => {
    expect(notFoundWords('bus', '4381')).toContain('number on the bus');
    expect(notFoundWords('train', '5412')).toContain('car number');
    expect(notFoundWords('train', '842')).toContain('front of the first car');
    expect(notFoundWords('train', '842')).not.toContain('car number');
  });
});

describe('destinationState', () => {
  const listed = ['a', 'b', 'c'];
  const route = ['x', 'a', 'b', 'c', 'd', 'e'];

  it('is timed while the vehicle lists the stop', () => {
    expect(destinationState('a', listed, route, false)).toEqual({ kind: 'timed', index: 0 });
    expect(destinationState('c', listed, route, false)).toEqual({ kind: 'timed', index: 2 });
  });

  it('counts the stops to one past what a bus is timed to', () => {
    expect(destinationState('e', listed, route, false)).toEqual({ kind: 'untimed', stopsAway: 4 });
  });

  it('knows a bus has passed a stop behind it on the route', () => {
    expect(destinationState('x', listed, route, false)).toEqual({ kind: 'passed' });
  });

  it('cannot tell for a bus without the route', () => {
    expect(destinationState('e', listed, [], false)).toEqual({ kind: 'unknown' });
  });

  it('takes a train no longer listing the stop as past it', () => {
    expect(destinationState('x', listed, [], true)).toEqual({ kind: 'passed' });
  });

  it('has nothing to say before an answer or without a pick', () => {
    expect(destinationState('a', [], route, false)).toEqual({ kind: 'unknown' });
    expect(destinationState('', listed, route, true)).toEqual({ kind: 'unknown' });
  });
});

describe('stopsAhead', () => {
  const stop = (id: string) => ({ id, name: id.toUpperCase() });

  it('lists the route from the next stop on', () => {
    expect(stopsAhead([stop('b'), stop('c')], ['a', 'b', 'c', 'd'].map(stop)).map(s => s.id))
      .toEqual(['b', 'c', 'd']);
  });

  it('falls back to the timed stops, each once', () => {
    expect(stopsAhead([stop('b'), stop('c'), stop('b')], ['x', 'y'].map(stop)).map(s => s.id))
      .toEqual(['b', 'c']);
    expect(stopsAhead([], [])).toEqual([]);
  });
});

describe('stopsBeforeWords', () => {
  it('counts the stops before the destination', () => {
    expect(stopsBeforeWords(0)).toBe('Next stop');
    expect(stopsBeforeWords(1)).toBe('1 stop before it');
    expect(stopsBeforeWords(4)).toBe('4 stops before it');
  });
});
