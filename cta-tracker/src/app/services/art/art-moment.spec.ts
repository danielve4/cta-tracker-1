import { describe, expect, it } from 'vitest';
import {
  ART_HIDE_MINUTES, ART_SHOW_MINUTES, nextArrivalLine, nextArtShowing, reasonLine, soonestArrival, waitLine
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

describe('nextArtShowing', () => {
  it('shows when nothing is listed', () => {
    expect(nextArtShowing(false, null)).toBe(true);
    expect(nextArtShowing(true, null)).toBe(true);
  });

  it('appears only once there is time to look', () => {
    expect(nextArtShowing(false, at(ART_SHOW_MINUTES - 1))).toBe(false);
    expect(nextArtShowing(false, at(ART_SHOW_MINUTES))).toBe(true);
    expect(nextArtShowing(false, at(20))).toBe(true);
  });

  it('stays through the gap, then leaves when the vehicle is close', () => {
    expect(nextArtShowing(true, at(ART_SHOW_MINUTES - 1))).toBe(true);
    expect(nextArtShowing(true, at(ART_HIDE_MINUTES + 1))).toBe(true);
    expect(nextArtShowing(true, at(ART_HIDE_MINUTES))).toBe(false);
    expect(nextArtShowing(true, at(0))).toBe(false);
  });

  it('does not flicker when a prediction wobbles around the show threshold', () => {
    let showing = false;
    const seen = [5, 3, 4, 3, 4, 3].map(minutes => showing = nextArtShowing(showing, at(minutes)));
    expect(seen).toEqual([true, true, true, true, true, true]);
  });

  it('comes back after a vehicle leaves and the next is far off', () => {
    let showing = true;
    const seen = [3, 2, 0, 11].map(minutes => showing = nextArtShowing(showing, at(minutes)));
    expect(seen).toEqual([true, false, false, true]);
  });
});

describe('wording', () => {
  it('says how long there is to look', () => {
    expect(waitLine('train', at(6))).toBe('Next train in 6 min. Time for a look.');
    expect(waitLine('bus', at(11))).toBe('Next bus in 11 min. Time for a look.');
    expect(waitLine('bus', null)).toBe('No buses listed right now. Time for a look.');
  });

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
