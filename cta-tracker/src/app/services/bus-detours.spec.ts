import { describe, expect, it } from 'vitest';
import { activeDetours, detourAlerts, parseDetourDate, BusDetour } from './bus-detours';
import { ServiceAlert } from './alerts/alert-model';

const now = new Date(2026, 11, 6, 9, 0);

function detour(over: Partial<BusDetour> = {}): BusDetour {
  return {
    id: '7001',
    st: 1,
    desc: 'Clark between Fullerton and Diversey',
    rtdirs: [{ rt: '22', dir: 'NORTHBOUND' }, { rt: '22', dir: 'SOUTHBOUND' }],
    startdt: '20261206 06:00',
    enddt: '20261206 18:00',
    ...over
  };
}

describe('parseDetourDate', () => {
  it('reads Bus Tracker wall-clock times as local times', () => {
    expect(parseDetourDate('20261206 08:45')).toEqual(new Date(2026, 11, 6, 8, 45));
    expect(parseDetourDate('')).toBeNull();
    expect(parseDetourDate(undefined)).toBeNull();
  });
});

describe('activeDetours', () => {
  it('keeps a detour in force on the route and direction', () => {
    expect(activeDetours({ dtrs: [detour()] }, '22', 'Northbound', now)).toHaveLength(1);
  });

  it('drops canceled, ended and not-yet-started detours', () => {
    const response = {
      dtrs: [
        detour({ st: 0 }),
        detour({ st: '0' }),
        detour({ enddt: '20261206 08:00' }),
        detour({ startdt: '20261206 10:00' })
      ]
    };
    expect(activeDetours(response, '22', 'Northbound', now)).toEqual([]);
  });

  it('keeps a detour with no end time', () => {
    expect(activeDetours({ dtrs: [detour({ enddt: undefined })] }, '22', '', now)).toHaveLength(1);
  });

  it('drops a detour on another route or direction', () => {
    const one = detour({ rtdirs: [{ rt: '22', dir: 'SOUTHBOUND' }] });
    expect(activeDetours({ dtrs: [one] }, '22', 'Northbound', now)).toEqual([]);
    expect(activeDetours({ dtrs: [one] }, '36', '', now)).toEqual([]);
  });

  it('copes with no detours or an error', () => {
    expect(activeDetours({}, '22', '', now)).toEqual([]);
    expect(activeDetours(undefined, '22', '', now)).toEqual([]);
  });
});

describe('detourAlerts', () => {
  it('turns a detour into a bus alert for the banner', () => {
    const [alert] = detourAlerts([detour()], '22', []);
    expect(alert.id).toBe('detour-7001');
    expect(alert.headline).toBe('Clark between Fullerton and Diversey');
    expect(alert.severity).toBeGreaterThanOrEqual(20);
    expect(alert.services).toEqual([{ type: 'B', id: '22', name: 'Route 22', backColor: null, textColor: null }]);
    expect(alert.end).toEqual(new Date(2026, 11, 6, 18, 0));
  });

  it('leaves out a detour a Customer Alert already describes', () => {
    const existing = { headline: '22 Clark Reroute', shortDescription: 'Buses reroute: Clark between Fullerton and Diversey.' } as ServiceAlert;
    expect(detourAlerts([detour()], '22', [existing])).toEqual([]);
  });
});
