import { describe, expect, it } from 'vitest';
import { activeDetours, detourAlerts, detourStops, parseDetourDate, BusDetour, DetourStop, DETOUR_SEVERITY, SKIPPED_STOP_SEVERITY } from './bus-detours';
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

const stops: DetourStop[] = [
  { stpid: '1', stpnm: 'Damen & Harrison' },
  { stpid: '2', stpnm: 'Damen & Roosevelt', dtrrem: ['7001'] },
  { stpid: '3', stpnm: 'Damen & 14th Street', dtrrem: ['7001', '9999'] },
  { stpid: '4', stpnm: 'Damen & Fulton', dtrrem: ['9999'] },
  { stpid: '5', stpnm: 'Western & Lake', dtradd: ['7001'] }
];

describe('detourStops', () => {
  it('lists the stops one detour skips and adds, in the order CTA lists them', () => {
    expect(detourStops('7001', stops)).toEqual({
      skipped: ['Damen & Roosevelt', 'Damen & 14th Street'],
      added: ['Western & Lake']
    });
    expect(detourStops('9999', stops)).toEqual({ skipped: ['Damen & 14th Street', 'Damen & Fulton'], added: [] });
  });

  it('copes with no stops', () => {
    expect(detourStops('7001', undefined)).toEqual({ skipped: [], added: [] });
  });
});

describe('detourAlerts', () => {
  it('turns a detour into a bus alert for the banner', () => {
    const [alert] = detourAlerts([detour()], '22', []);
    expect(alert.id).toBe('detour-7001');
    expect(alert.headline).toBe('Route 22 detour');
    expect(alert.shortDescription).toBe('Buses on this route are detoured.');
    expect(alert.severity).toBe(DETOUR_SEVERITY);
    expect(alert.major).toBe(false);
    expect(alert.services).toEqual([{ type: 'B', id: '22', name: 'Route 22', backColor: null, textColor: null }]);
    expect(alert.end).toEqual(new Date(2026, 11, 6, 18, 0));
  });

  it('names the route and direction from what the screen knows', () => {
    const [alert] = detourAlerts([detour()], '50', [], { routeName: 'Damen', direction: 'Northbound' });
    expect(alert.headline).toBe('Damen northbound detour');
  });

  it("keeps CTA's text when it is words and drops it when it is a code", () => {
    const [words] = detourAlerts([detour()], '22', []);
    expect(words.fullHtml).toBe('<p>Clark between Fullerton and Diversey</p>');
    const [code] = detourAlerts([detour({ desc: '050_NB_B594-26REV' })], '50', []);
    expect(code.fullHtml).toBe('');
  });

  it('lists the stops the detour skips and adds', () => {
    const [alert] = detourAlerts([detour({ desc: '050_NB_B594-26REV' })], '50', [], { stops, stopId: '1' });
    expect(alert.shortDescription).toBe('Skips 2 stops. Adds 1 temporary stop.');
    expect(alert.fullHtml).toBe(
      '<p>Skipped stops:</p><ul><li>Damen &amp; Roosevelt</li><li>Damen &amp; 14th Street</li></ul>' +
      '<p>Temporary stops:</p><ul><li>Western &amp; Lake</li></ul>'
    );
    expect(alert.major).toBe(false);
  });

  it('says first, and marks it major, when the stop on screen is skipped', () => {
    const [alert] = detourAlerts([detour()], '50', [], { stops, stopId: '2' });
    expect(alert.shortDescription).toBe('Buses skip this stop during the detour. Skips 2 stops. Adds 1 temporary stop.');
    expect(alert.fullHtml.startsWith('<p><strong>Buses skip this stop during the detour.</strong></p><p>Clark between')).toBe(true);
    expect(alert.severity).toBe(SKIPPED_STOP_SEVERITY);
    expect(alert.major).toBe(true);
  });

  it('escapes CTA text before it reaches the banner', () => {
    const [alert] = detourAlerts([detour({ desc: 'Clark <b>closed</b>' })], '22', [],
      { stops: [{ stpid: '9', stpnm: 'A & "B"', dtrrem: ['7001'] }] });
    expect(alert.fullHtml).toBe('<p>Clark &lt;b&gt;closed&lt;/b&gt;</p><p>Skipped stops:</p><ul><li>A &amp; &quot;B&quot;</li></ul>');
  });

  it('leaves out a detour a Customer Alert already describes', () => {
    const existing = { headline: '22 Clark Reroute', shortDescription: 'Buses reroute: Clark between Fullerton and Diversey.' } as ServiceAlert;
    expect(detourAlerts([detour()], '22', [existing])).toEqual([]);
  });

  it('keeps a detour with no text of its own', () => {
    const existing = { headline: 'Anything', shortDescription: 'At all' } as ServiceAlert;
    expect(detourAlerts([detour({ desc: '' })], '22', [existing])).toHaveLength(1);
  });
});
