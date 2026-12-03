import { describe, expect, it } from 'vitest';
import {
  HUNG_AREA, HUNG_MAX_HEIGHT, HUNG_MAX_WIDTH, countdownMinutes, hungSize, nextArrivalLine, reasonLine, soonestArrival
} from './art-moment';

const at = (minutes: number, destination = 'Howard') => ({ minutes, destination });

describe('soonestArrival', () => {
  it('is null with nothing listed', () => {
    expect(soonestArrival([])).toBeNull();
  });

  it('finds the soonest whatever the order', () => {
    // Train groups arrive per direction, so the first item is not always the soonest.
    expect(soonestArrival([
      { countdown: '9', destination: 'Howard' },
      { countdown: '3', destination: '95th/Dan Ryan' },
      { countdown: '12', destination: 'Howard' }
    ])).toEqual(at(3, '95th/Dan Ryan'));
  });

  it('reads DUE as now', () => {
    expect(soonestArrival([{ countdown: '4', destination: 'A' }, { countdown: 'DUE', destination: 'B' }]))
      .toEqual(at(0, 'B'));
  });

  it('skips a countdown with no usable time', () => {
    expect(soonestArrival([{ countdown: 'DLY', destination: 'A' }, { countdown: '7', destination: 'B' }]))
      .toEqual(at(7, 'B'));
    expect(soonestArrival([{ countdown: 'DLY', destination: 'A' }, { countdown: '', destination: 'B' }])).toBeNull();
  });

  it('keeps the first of two equally soon arrivals', () => {
    expect(soonestArrival([{ countdown: '5', destination: 'A' }, { countdown: '5', destination: 'B' }]))
      .toEqual(at(5, 'A'));
  });
});

describe('countdownMinutes', () => {
  it('reads DUE as now and a number as minutes', () => {
    expect(countdownMinutes('DUE')).toBe(0);
    expect(countdownMinutes('7')).toBe(7);
  });

  it('has no time for anything else', () => {
    expect(countdownMinutes('DLY')).toBeNull();
    expect(countdownMinutes('--')).toBeNull();
    expect(countdownMinutes('')).toBeNull();
  });
});

describe('hungSize', () => {
  it('keeps the work\'s own proportions', () => {
    for (const [width, height] of [[1458, 819], [800, 1000], [1000, 1000], [843, 1200]]) {
      const size = hungSize(width, height);
      expect(size.width / size.height).toBeCloseTo(width / height, 1);
    }
  });

  it('gives works of different shapes about the same area', () => {
    const square = hungSize(1000, 1000);
    const upright = hungSize(800, 1000);
    expect(square.width * square.height).toBeCloseTo(HUNG_AREA, -3);
    expect(upright.width * upright.height).toBeCloseTo(HUNG_AREA, -3);
  });

  it('caps an extreme shape so it cannot crowd the stop\'s name', () => {
    const frieze = hungSize(3000, 600);
    const panel = hungSize(500, 2000);
    expect(frieze.width).toBeLessThanOrEqual(HUNG_MAX_WIDTH);
    expect(panel.height).toBeLessThanOrEqual(HUNG_MAX_HEIGHT);
  });

  it('falls back to a square for a work with no usable size', () => {
    const size = hungSize(0, 0);
    expect(size.width).toBe(size.height);
  });
});

describe('wording', () => {
  it('names the next arrival for the gallery strip', () => {
    expect(nextArrivalLine('train', at(5))).toBe('Train to Howard in 5 min');
    expect(nextArrivalLine('bus', at(0, 'Navy Pier'))).toBe('Bus to Navy Pier is due');
    expect(nextArrivalLine('train', at(2, ''))).toBe('Next train in 2 min');
    expect(nextArrivalLine('train', null)).toBe('No trains listed right now');
    expect(nextArrivalLine('bus', null)).toBe('No buses listed right now');
  });

  it('says why the work is here', () => {
    expect(reasonLine('place', 'Red Line')).toContain('this stop');
    expect(reasonLine('line', 'Red Line')).toBe('Chosen for the Red Line\'s colour.');
    expect(reasonLine('line', '')).toBe('Chosen for this line\'s colour.');
    expect(reasonLine('city', '')).toBe('Made in Chicago, or about it.');
  });
});
