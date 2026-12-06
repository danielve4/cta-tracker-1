import { describe, expect, it } from 'vitest';
import { compassSides, stopListNotes, ListedStop } from './stop-list-notes';
import { BusDetour } from './bus-detours';

const detour: BusDetour = { id: 'D1', st: 1, desc: '050_NB', startdt: '20261116 09:00', enddt: '20261219 23:50' };

const stops: ListedStop[] = [
  { stpid: '8901', stpnm: 'Damen & Roosevelt', lat: 41.866515, lon: -87.67612, dtrrem: ['D1'] },
  { stpid: '8902', stpnm: 'Damen & Roosevelt', lat: 41.86727, lon: -87.67612 },
  { stpid: '8907', stpnm: 'Damen & Harrison', lat: 41.873913, lon: -87.676295 },
  { stpid: '8956', stpnm: 'Damen & Sunnyside', lat: 41.963147, lon: -87.678962, dtradd: ['D1'] }
];

describe('stopListNotes', () => {
  it('marks stops a detour in force skips or adds, with its end date', () => {
    const notes = stopListNotes(stops, [detour]);
    expect(notes.get('8901')).toMatchObject({ detour: 'Buses skip this stop during a detour, until Dec 19', skipped: true });
    expect(notes.get('8956')).toMatchObject({ detour: 'Temporary stop during a detour, until Dec 19', skipped: false });
    expect(notes.get('8907')).toEqual({ detour: null, skipped: false, tellApart: null });
  });

  it('ignores detour ids that are not in force', () => {
    const notes = stopListNotes(stops, []);
    expect(notes.get('8901')?.detour).toBeNull();
    expect(notes.get('8956')?.detour).toBeNull();
  });

  it('reads the marks from the live list when there is one', () => {
    const live = stops.map(stop => ({ ...stop, dtrrem: stop.stpid === '8907' ? ['D1'] : undefined, dtradd: undefined }));
    const notes = stopListNotes(stops, [detour], live);
    expect(notes.get('8901')?.skipped).toBe(false);
    expect(notes.get('8907')?.skipped).toBe(true);
  });

  it('leaves out the date when a detour has no end', () => {
    const notes = stopListNotes(stops, [{ ...detour, enddt: undefined }]);
    expect(notes.get('8901')?.detour).toBe('Buses skip this stop during a detour');
  });

  it('tells apart two stops with the same name by number and side', () => {
    const notes = stopListNotes(stops, []);
    expect(notes.get('8901')?.tellApart).toBe('Stop 8901, the south one');
    expect(notes.get('8902')?.tellApart).toBe('Stop 8902, the north one');
    expect(notes.get('8907')?.tellApart).toBeNull();
  });

  it('gives three or more same-name stops their numbers alone', () => {
    const three = [...stops.slice(0, 2), { stpid: '9000', stpnm: 'damen & roosevelt ', lat: 41.87, lon: -87.68 }];
    const notes = stopListNotes(three, []);
    expect(notes.get('8901')?.tellApart).toBe('Stop 8901');
    expect(notes.get('9000')?.tellApart).toBe('Stop 9000');
  });
});

describe('compassSides', () => {
  it('uses the axis the stops are further apart on', () => {
    expect(compassSides({ stpid: 'a', stpnm: '', lat: 41.9, lon: -87.70 }, { stpid: 'b', stpnm: '', lat: 41.9001, lon: -87.69 }))
      .toEqual(['west', 'east']);
    expect(compassSides({ stpid: 'a', stpnm: '', lat: 41.91, lon: -87.7 }, { stpid: 'b', stpnm: '', lat: 41.9, lon: -87.7 }))
      .toEqual(['north', 'south']);
  });

  it('says nothing without positions or when they match', () => {
    expect(compassSides({ stpid: 'a', stpnm: '' }, { stpid: 'b', stpnm: '', lat: 1, lon: 1 })).toBeNull();
    expect(compassSides({ stpid: 'a', stpnm: '', lat: 1, lon: 1 }, { stpid: 'b', stpnm: '', lat: 1, lon: 1 })).toBeNull();
  });
});
