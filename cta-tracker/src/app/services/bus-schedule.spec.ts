import { describe, expect, it } from 'vitest';
import { CLOCK_ONLY_AFTER_MS, SCHEDULED_NOTE, departureDay, scheduledHeadwayGroups, upcomingDepartures } from './bus-schedule';

const NOW = Date.UTC(2026, 11, 7, 12, 0);
const min = (m: number) => NOW + m * 60_000;

describe('upcomingDepartures', () => {
  it('is empty for an unknown stop, a missing response or no list', () => {
    expect(upcomingDepartures(null, NOW)).toEqual([]);
    expect(upcomingDepartures({ stopId: '1', known: false, departures: [{ rt: '22', rtdir: 'Northbound', des: 'Howard', at: min(5) }] }, NOW)).toEqual([]);
    expect(upcomingDepartures({ stopId: '1', known: true } as never, NOW)).toEqual([]);
  });

  it('sorts soonest first and drops departures gone over a minute and malformed ones', () => {
    const departures = upcomingDepartures({
      stopId: '1',
      known: true,
      departures: [
        { rt: '22', rtdir: 'Northbound', des: 'Howard', at: min(20) },
        { rt: '22', rtdir: 'Northbound', des: 'Howard', at: min(-5) },
        { rt: '22', rtdir: 'Northbound', des: 'Howard', at: min(-0.5) },
        { rt: '', rtdir: 'Northbound', des: 'Howard', at: min(3) },
        { rt: '22', rtdir: 'Northbound', des: 'Howard', at: Number.NaN },
        { rt: '36', rtdir: 'Northbound', des: 'Devon', at: min(8) }
      ]
    }, NOW);
    expect(departures.map(d => d.at)).toEqual([min(-0.5), min(8), min(20)]);
  });
});

describe('scheduledHeadwayGroups', () => {
  const departures = [
    { rt: '36', rtdir: 'Southbound', des: 'Harrison', at: min(4) },
    { rt: '22', rtdir: 'Southbound', des: 'Harrison', at: min(12) },
    { rt: '22', rtdir: 'Northbound', des: 'Howard', at: min(0.5) },
    { rt: '22', rtdir: 'Southbound', des: 'Harrison', at: min(42) }
  ];

  it('groups by route and direction in the live panels order', () => {
    const groups = scheduledHeadwayGroups(departures, NOW, '#123', '#fff');
    expect(groups.map(g => g.key)).toEqual(['22_Northbound', '22_Southbound', '36_Southbound']);
    expect(groups[1]).toMatchObject({ label: 'Southbound', code: 'RT_22', color: '#123', textColor: '#fff', canceled: [] });
    expect(groups[1].arrivals.map(a => a.countdown)).toEqual(['12', '42']);
  });

  it('marks every row as scheduled, links it nowhere and says it is not live', () => {
    const [north] = scheduledHeadwayGroups(departures, NOW, '#123', '#fff');
    expect(north.arrivals[0]).toMatchObject({
      countdown: 'DUE',
      arrivalEpochMs: min(0.5),
      destNm: 'Howard',
      status: 'scheduled',
      flag: 'SCH',
      note: SCHEDULED_NOTE,
      distance: '',
      link: null
    });
    expect(north.arrivals[0].ariaLabel).toContain('Route 22 Northbound: due now to Howard, scheduled at');
    expect(north.arrivals[0].ariaLabel).toContain('not tracked live');
  });

  it('names the route when a departure has no direction or headsign', () => {
    const [group] = scheduledHeadwayGroups([{ rt: '4', rtdir: '', des: '', at: min(9) }], NOW, '#123', '#fff');
    expect(group.label).toBe('Route 4');
    expect(group.arrivals[0].destNm).toBe('Route 4');
    expect(group.arrivals[0].ariaLabel).toMatch(/^Route 4: 9 min to Route 4/);
  });
});

describe('far-off departures', () => {
  const now = new Date(2026, 11, 6, 19, 20).getTime();
  const at = (y: number, m: number, d: number, h: number, mi: number) => new Date(y, m, d, h, mi).getTime();

  it('names the day on the device calendar', () => {
    expect(departureDay(at(2026, 11, 6, 22, 0), now)).toEqual({ long: 'Today', short: 'TODAY' });
    expect(departureDay(at(2026, 11, 7, 6, 14), now)).toEqual({ long: 'Tomorrow', short: 'TMRW' });
    expect(departureDay(at(2026, 11, 8, 6, 14), now)).toEqual({ long: 'Tuesday', short: 'TUE' });
  });

  it('keeps minutes up to an hour and switches to the day past it', () => {
    const [panel] = scheduledHeadwayGroups([
      { rt: '1', rtdir: 'Northbound', des: 'Union Station', at: now + CLOCK_ONLY_AFTER_MS },
      { rt: '1', rtdir: 'Northbound', des: 'Union Station', at: at(2026, 11, 7, 6, 14) }
    ], now, '#123', '#fff');
    expect(panel.arrivals[0].countdown).toBe('60');
    expect(panel.arrivals[0].day).toBeUndefined();
    expect(panel.arrivals[1].countdown).toBe('TMRW');
    expect(panel.arrivals[1].day).toBe('Tomorrow');
    expect(panel.arrivals[1].ariaLabel).toBe('Route 1 Northbound: tomorrow to Union Station, scheduled at 6:14 AM, not tracked live');
  });
});
