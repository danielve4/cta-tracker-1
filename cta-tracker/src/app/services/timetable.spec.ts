import { describe, expect, it } from 'vitest';
import {
  TimetableResponse, TimetableWay, busTripKey, busWayFor, clockWithDay, minutesAlong, minutesFromStart, scheduleNote, scheduledTimes,
  serviceLine, timetableAlongUrl, timetableLateUrl, timetableRideUrl, timetableStopUrl, trainWayFor
} from './timetable';

const MIN = 60_000;
const NOW = new Date(2026, 11, 8, 23, 0).getTime();
const BASE = 'https://proxy.example';

const way = (over: Partial<TimetableWay>): TimetableWay =>
  ({ dir: '0', heads: [], next: [NOW + 4 * MIN], last: null, first: null, allNight: false, everyMin: null, ...over });

describe('URLs', () => {
  it('builds each kind, and refuses what the Worker would drop', () => {
    expect(timetableStopUrl(BASE, ['77', 'X9', '77'], 1932)).toBe(`${BASE}/timetable?kind=stop&route=77%2CX9&stop=1932`);
    expect(timetableStopUrl(BASE, ['bad route!'], 1932)).toBeUndefined();
    expect(timetableAlongUrl(BASE, 'Blue', '40890')).toBe(`${BASE}/timetable?kind=along&route=Blue&from=40890`);
    expect(timetableRideUrl(BASE, 'Blue', '40890', '40380', { departs: [NOW, NaN] }))
      .toBe(`${BASE}/timetable?kind=ride&route=Blue&from=40890&to=40380&departs=${NOW}`);
    expect(timetableRideUrl(BASE, 'Blue', '40890', '40380', { departs: [NaN] })).toBeUndefined();
    expect(timetableRideUrl(BASE, 'Blue', '40890', '40380', { after: NOW, limit: 40 }))
      .toBe(`${BASE}/timetable?kind=ride&route=Blue&from=40890&to=40380&after=${NOW}&limit=10`);
    expect(timetableLateUrl(BASE, ['77'], 1932, [{ trip: '1001', at: NOW }]))
      .toContain('kind=late');
  });
});

describe('ways', () => {
  const response: TimetableResponse = {
    known: true,
    routes: [
      { route: '77', known: true, ways: [way({ dir: 'Eastbound', heads: ['Inner Drive'] }), way({ dir: 'Westbound', heads: ['Harlem'] })] },
      { route: 'Blue', known: true, ways: [way({ dir: '1', heads: ["O'Hare"] }), way({ dir: '5', heads: ['Forest Park', 'UIC-Halsted'] })] }
    ]
  };
  it('finds a bus way by its Bus Tracker direction', () => {
    expect(busWayFor(response, '77', 'Westbound')?.heads).toEqual(['Harlem']);
    expect(busWayFor(response, '77', 'Northbound')).toBeNull();
  });
  it('finds a train way by where its trains go, folding punctuation', () => {
    expect(trainWayFor(response, 'Blue', 'OHare', [])?.dir).toBe('1');
    expect(trainWayFor(response, 'Blue', null, ['UIC-Halsted'])?.dir).toBe('5');
    expect(trainWayFor(response, 'Blue', null, ['Kimball'])).toBeNull();
  });
});

describe('serviceLine', () => {
  it('says how often and when the last one leaves', () => {
    expect(serviceLine(way({ everyMin: 8, last: NOW + 98 * MIN, first: NOW + 6 * 60 * MIN }), NOW, 'train'))
      .toBe('Every 8 min now. Last train 12:38 AM tomorrow, then 5:00 AM tomorrow.');
    expect(serviceLine(way({ everyMin: 10, last: NOW + 5 * 60 * MIN }), NOW, 'bus')).toBe('Every 10 min now. Last bus 4:00 AM tomorrow.');
    expect(serviceLine(way({ allNight: true, everyMin: 15 }), NOW, 'train')).toBe('Every 15 min now. Runs all night.');
    // As a rush ends the gaps grow, and the line gives the range.
    expect(serviceLine(way({ allNight: true, everyMin: 6, everyRange: [6, 12] }), NOW, 'train'))
      .toBe('Every 6 to 12 min now. Runs all night.');
    // A range that says nothing new falls back to the one figure.
    expect(serviceLine(way({ everyMin: 8, everyRange: [8, 8] }), NOW, 'train')).toBe('Every 8 min now.');
    expect(serviceLine(way({ everyMin: 8, everyRange: null }), NOW, 'train')).toBe('Every 8 min now.');
  });
  it('says when the next one comes once service has stopped', () => {
    expect(serviceLine(way({ next: [NOW + 6 * 60 * MIN] }), NOW, 'bus')).toBe('No more buses for now. Next one 5:00 AM tomorrow.');
  });
  it('has nothing to say with nothing coming', () => {
    expect(serviceLine(way({ next: [] }), NOW, 'bus')).toBeNull();
    expect(serviceLine(null, NOW, 'bus')).toBeNull();
  });
});

describe('scheduleNote', () => {
  it('words how far it runs from schedule, from two minutes', () => {
    expect(scheduleNote(NOW + 6 * MIN, NOW)).toBe('6 min behind schedule');
    expect(scheduleNote(NOW - 3 * MIN, NOW)).toBe('3 min ahead of schedule');
    expect(scheduleNote(NOW + MIN, NOW)).toBeNull();
    expect(scheduleNote(NOW, null)).toBeNull();
  });
});

describe('lookups', () => {
  it('reads scheduled trip times, minutes along and minutes from the start', () => {
    const response: TimetableResponse = {
      known: true,
      routes: [{
        route: '77', known: true,
        trips: [{ trip: '1001', at: NOW }, { trip: '1002', at: null }],
        ways: [
          { dir: 'Eastbound', head: 'Inner Drive', from: '100', stops: [{ id: '101', min: 2 }, { id: '102', min: 5 }] },
          { dir: 'Westbound', head: 'Harlem', from: '200', stops: [{ id: '101', min: 1 }] }
        ]
      }]
    };
    expect([...scheduledTimes(response)]).toEqual([['1001', NOW]]);
    expect(minutesAlong(response, '77').get('101')).toBe(1);
    const start = minutesFromStart(response, '77', 'Eastbound');
    expect(start?.from).toBe('100');
    expect(start?.minutes.get('100')).toBe(0);
    expect(start?.minutes.get('102')).toBe(5);
  });
  it('words a time with its day', () => {
    expect(clockWithDay(NOW + 30 * MIN, NOW)).toBe('11:30 PM');
    expect(clockWithDay(NOW + 2 * 60 * MIN, NOW)).toBe('1:00 AM tomorrow');
  });
});

describe('busTripKey', () => {
  it('asks for a bus by its scheduled start, since trip numbers differ', () => {
    expect(busTripKey({ stst: 88200 })).toBe('s88200');
    expect(busTripKey({ stst: '0' })).toBe('s0');
    expect(busTripKey({})).toBe('');
    expect(busTripKey({ stst: -5 })).toBe('');
  });
});
