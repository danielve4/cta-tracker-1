import { describe, expect, it } from 'vitest';
import type { ArrivalGroup, TrainArrivalDisplay } from '../train-arrivals/train-arrival-groups';
import {
  BusHeadwayInput, arrivalFigure, arrivalReason, busHeadwayGroups, busStatus, countdownDigits, heroMeta, gapBeforeLater, heroDistance, labelParts,
  stackedTrainOrder, trainHeadwayGroups, trainStatus, usualDestination, withSwings, withTimetable, type HeadwayArrival
} from './stacked-headway';

function train(overrides: Partial<TrainArrivalDisplay> = {}): TrainArrivalDisplay {
  return {
    staId: '40570', stpId: '30111', staNm: 'California', stpDe: 'Service toward O\'Hare',
    rn: '101', rt: 'Blue', destSt: '30171', destNm: "O'Hare", trDr: '1',
    prdt: '2026-12-06T16:00:00', arrT: '2026-12-06T16:04:00',
    isApp: '0', isSch: '0', isDly: '0', isFlt: '0', flags: null,
    countdown: '4', arrivalEpochMs: new Date(2026, 11, 6, 16, 4).getTime(),
    apiArrivalTime: '4:04 PM', distance: '~0.4 mi', lineColor: 'var(--cta-blue)',
    ...overrides
  };
}

function group(trDr: string, arrivals: TrainArrivalDisplay[], label = `Dir ${trDr}`): ArrivalGroup {
  return { key: `Blue_${trDr}`, trDr, directionLabel: label, arrivals };
}

function bus(overrides: Partial<BusHeadwayInput> = {}): BusHeadwayInput {
  return {
    tmstmp: '20261206 16:00', typ: 'A', stpnm: 'Clark & Diversey', stpid: '1917', vid: '4154',
    dstp: 1200, rt: '22', rtdd: '22', rtdir: 'Northbound', des: 'Howard', prdtm: '20261206 16:08',
    tablockid: '22 -701', tatripid: '1001', dly: false, prdctdn: '8', zone: '',
    arrivalEpochMs: new Date(2026, 11, 6, 16, 8).getTime(), distance: '0.2 mi', change: null,
    ...overrides
  };
}

describe('stackedTrainOrder', () => {
  it("orders by CTA's trDr when no destination is picked", () => {
    const groups = [group('5', [train({ trDr: '5' })], 'Forest Park-bound'), group('1', [train()], "O'Hare-bound")];
    expect(stackedTrainOrder(groups).map(g => g.trDr)).toEqual(['1', '5']);
  });

  it('puts the direction that reaches the destination first', () => {
    const toward = train({ trDr: '5', destination: { name: 'Clark/Lake', epochMs: 0, rideMinutes: 12 } });
    const groups = [group('1', [train()]), group('5', [toward])];
    expect(stackedTrainOrder(groups).map(g => g.trDr)).toEqual(['5', '1']);
  });

  it('keeps an unknown direction last', () => {
    expect(stackedTrainOrder([group('9', [train()]), group('5', [train()])]).map(g => g.trDr)).toEqual(['5', '9']);
  });
});

describe('trainHeadwayGroups', () => {
  it('builds a panel per direction with a follow link per train', () => {
    const [panel] = trainHeadwayGroups([group('1', [train(), train({ rn: '102', countdown: 'DUE' })], "O'Hare-bound")],
      '40570', () => '#FFFFFF');
    expect(panel.code).toBe('DIR_1');
    expect(panel.label).toBe("O'Hare-bound");
    expect(panel.color).toBe('var(--cta-blue)');
    expect(panel.arrivals[0].link).toEqual({ commands: ['/train-follow', '101'], queryParams: { from: '40570', rt: 'Blue' } });
    expect(panel.arrivals[1].status).toBe('due');
    expect(panel.canceled).toEqual([]);
  });

  it('says why a scheduled or faulted train may not come', () => {
    const [panel] = trainHeadwayGroups([group('1', [
      train({ isSch: '1' }),
      train({ rn: '102', isSch: '1', isFlt: '1' }),
      train({ rn: '103', isDly: '1' })
    ])], '40570', () => '#FFFFFF');
    expect(panel.arrivals.map(a => [a.status, a.flag, a.note])).toEqual([
      ['scheduled', 'SCH', 'Scheduled time, not live'],
      ['scheduled', 'SCH', 'Tracking fault, may not be running'],
      ['delayed', 'DLY', null]
    ]);
  });

  it('keeps a timetable-only train marked as not live as its countdown runs down to DUE', () => {
    const at = (countdown: string) => {
      const [panel] = trainHeadwayGroups([group('1', [train({ isSch: '1', countdown })], "O'Hare-bound")], '40570', () => '#FFFFFF');
      return panel.arrivals[0];
    };
    const twoOut = at('2');
    expect(twoOut.status).toBe('scheduled');
    expect(arrivalReason(twoOut)).toBe('');
    expect(twoOut.ariaLabel).toBe("O'Hare-bound: 2 min to O'Hare, scheduled");

    const due = at('DUE');
    expect(due.status).toBe('due');
    expect(arrivalReason(due)).toBe('Scheduled time, not live.');
    expect(due.ariaLabel).toBe("O'Hare-bound: due now to O'Hare, scheduled");
  });

  it('keeps the not-live warning on a scheduled train that is also delayed', () => {
    const [panel] = trainHeadwayGroups([group('1', [train({ isSch: '1', isDly: '1' })], "O'Hare-bound")], '40570', () => '#FFFFFF');
    expect(panel.arrivals[0].status).toBe('delayed');
    expect(arrivalReason(panel.arrivals[0])).toBe('Scheduled time, not live.');
    expect(panel.arrivals[0].ariaLabel).toBe("O'Hare-bound: 4 min to O'Hare, delayed, scheduled");
  });

  it('names the destination time for a screen reader', () => {
    const reaching = train({ destination: { name: 'Clark/Lake', epochMs: new Date(2026, 11, 6, 16, 16).getTime(), rideMinutes: 12 } });
    const [panel] = trainHeadwayGroups([group('1', [reaching], "O'Hare-bound")], '40570', () => '#FFFFFF');
    expect(panel.arrivals[0].ariaLabel).toBe("O'Hare-bound: 4 min to O'Hare, reaches Clark/Lake at 4:16 PM");
  });
});

describe('trainStatus', () => {
  it('calls a due train due whatever else it says', () => {
    expect(trainStatus(train({ countdown: 'DUE', isDly: '1' }))).toBe('due');
  });
});

describe('busHeadwayGroups', () => {
  it('groups by route and direction, directions in order, routes in number order', () => {
    const panels = busHeadwayGroups([
      bus({ rt: '36', rtdir: 'Southbound', vid: '1' }),
      bus({ rt: '22', rtdir: 'Southbound', vid: '2' }),
      bus({ rt: '151', rtdir: 'Northbound', vid: '3' }),
      bus({ rt: '22', rtdir: 'Northbound', vid: '4' })
    ], 1917, 'var(--paint)', 'var(--wall)');
    expect(panels.map(p => p.key)).toEqual(['22_Northbound', '151_Northbound', '22_Southbound', '36_Southbound']);
    expect(panels[0].code).toBe('RT_22');
    expect(panels[0].label).toBe('Northbound');
    expect(panels[0].color).toBe('var(--paint)');
    expect(panels[0].textColor).toBe('var(--wall)');
  });

  it('puts the panels whose buses reach the destination first', () => {
    const reaches = { name: 'Clark & Addison', epochMs: new Date(2026, 11, 6, 16, 17).getTime(), rideMinutes: 9 };
    const panels = busHeadwayGroups([
      bus({ rt: '22', rtdir: 'Northbound', vid: '1' }),
      bus({ rt: '36', rtdir: 'Northbound', vid: '2', destination: reaches })
    ], 1917, 'p', 't');
    expect(panels.map(p => p.key)).toEqual(['36_Northbound', '22_Northbound']);
    expect(panels[0].arrivals[0].destination).toEqual(reaches);
    expect(panels[0].arrivals[0].ariaLabel).toContain('reaches Clark & Addison at');
  });

  it('never lets a canceled bus reach the destination', () => {
    const reaches = { name: 'Clark & Addison', epochMs: 0, rideMinutes: 9 };
    const panels = busHeadwayGroups([
      bus({ rt: '22', vid: '1' }),
      bus({ rt: '36', vid: '2', destination: reaches, change: { kind: 'canceled', label: 'Canceled' } })
    ], 1917, 'p', 't');
    expect(panels.map(p => p.key)).toEqual(['22_Northbound', '36_Northbound']);
    expect(panels[1].canceled[0].destination).toBeUndefined();
  });

  it('keeps canceled buses out of the arrivals and lists them apart', () => {
    const [panel] = busHeadwayGroups([
      bus({ vid: '1', change: { kind: 'canceled', label: 'Canceled' } }),
      bus({ vid: '2', prdctdn: '12' })
    ], 1917, 'p', 't');
    expect(panel.arrivals.map(a => a.id)).toEqual(['2:1001']);
    expect(panel.canceled.map(a => a.status)).toEqual(['canceled']);
  });

  it('flags delays and words other changes', () => {
    const [panel] = busHeadwayGroups([
      bus({ vid: '1', dly: true, prdctdn: 'DLY' }),
      bus({ vid: '2', change: { kind: 'short-trip', label: 'Short trip, may end early' } })
    ], 1917, 'p', 't');
    expect(panel.arrivals.map(a => [a.status, a.flag, a.note])).toEqual([
      ['delayed', 'DLY', null],
      ['', '', 'Short trip, may end early']
    ]);
    expect(panel.arrivals[0].link).toEqual({
      commands: ['/follow', '1'],
      queryParams: { from: 1917, rt: '22', dir: 'Northbound', des: 'Howard' }
    });
  });
});

describe('busStatus', () => {
  it('ranks canceled over due', () => {
    expect(busStatus(bus({ prdctdn: 'DUE', change: { kind: 'canceled', label: 'Canceled' } }))).toBe('canceled');
    expect(busStatus(bus({ prdctdn: 'DUE' }))).toBe('due');
  });
});

describe('wording', () => {
  it('pads the countdown and shows dashes when it cannot be read', () => {
    expect(countdownDigits('4')).toBe('04');
    expect(countdownDigits('DUE')).toBe('00');
    expect(countdownDigits('DLY')).toBe('--');
  });

  it('shows the first arrival distance only when distances are on', () => {
    const [panel] = busHeadwayGroups([bus()], 1917, 'p', 't');
    expect(heroDistance(panel.arrivals[0], true)).toBe('0.2 mi');
    expect(heroDistance(panel.arrivals[0], false)).toBe('');
  });

  it('gives the gap to the arrival before each later one', () => {
    const [panel] = busHeadwayGroups([bus({ vid: '1', prdctdn: '3' }), bus({ vid: '2', prdctdn: '11' })], 1917, 'p', 't');
    expect(gapBeforeLater(panel.arrivals, 0)).toBe(8);
  });

  it('splits a label for line breaks at its underscores', () => {
    expect(labelParts('Forest Park-bound')).toEqual(['FOREST', 'PARK', 'BOUND']);
  });

  describe('usualDestination', () => {
    const to = (...names: string[]) => names.map(destNm => ({ destNm }));

    it('takes the terminal the header names, even when a short trip comes first', () => {
      expect(usualDestination('Forest Park-bound', to('UIC-Halsted', 'Forest Park', 'Forest Park'))).toBe('Forest Park');
      expect(usualDestination('Forest Park-bound', to('UIC-Halsted', 'UIC-Halsted', 'Forest Park'))).toBe('Forest Park');
    });

    it('otherwise takes the destination most arrivals share', () => {
      expect(usualDestination('Northbound', to('Howard', 'Belmont', 'Howard'))).toBe('Howard');
    });

    it('marks nothing when no destination stands out', () => {
      expect(usualDestination('Northbound', to('Howard', 'Belmont'))).toBeNull();
      expect(usualDestination('Northbound', [])).toBeNull();
    });

    it('is the only destination when all share one', () => {
      expect(usualDestination('Northbound', to('Howard', 'Howard'))).toBe('Howard');
    });
  });
});

describe('withTimetable', () => {
  const arrival = (id: string, status: HeadwayArrival['status']): HeadwayArrival => ({
    id, countdown: '5', arrivalEpochMs: 0, destNm: 'Harlem', status, flag: '', note: null, distance: '',
    link: null, ariaLabel: '', trip: id
  });
  it('adds the panel line and schedule notes, never on canceled or timetable rows', () => {
    const [group] = withTimetable([{
      key: '77_Westbound', label: 'Westbound', code: 'RT_77', color: '#000', textColor: '#fff', route: '77',
      arrivals: [arrival('a', ''), arrival('b', 'scheduled'), arrival('c', 'canceled')], canceled: []
    }], () => 'Every 8 min now.', a => `${a.id} late`);
    expect(group.service).toBe('Every 8 min now.');
    expect(group.arrivals.map(a => a.schedule)).toEqual(['a late', undefined, undefined]);
  });
});

describe('withSwings', () => {
  it('marks a bus whose time here moved by the threshold, and says so aloud', () => {
    const first = new Date(2026, 11, 6, 16, 8).getTime();
    const baselines = { 'bus:1917|4154:1001': { f: first - 4 * 60_000, l: first, s: first } };
    const groups = busHeadwayGroups([bus(), bus({ vid: '4155', tatripid: '1002' })], '1917', '#000', '#fff');
    const [panel] = withSwings(groups, baselines, 'bus:1917', 3);
    expect(panel.arrivals.map(a => a.swing)).toEqual([4, undefined]);
    expect(panel.arrivals.map(a => a.firstShownEpochMs)).toEqual([first - 4 * 60_000, undefined]);
    expect(panel.arrivals[0].ariaLabel).toMatch(/, 4 min later than first shown$/);
    expect(withSwings(groups, baselines, 'bus:1917', 5)[0].arrivals[0].swing).toBeUndefined();
    expect(withSwings(groups, baselines, 'bus:1917', 0)[0].arrivals[0].swing).toBeUndefined();
  });

  it('crosses nothing out for a run remembered from an earlier trip', () => {
    const at = new Date(2026, 11, 6, 16, 4).getTime();
    const earlier = at - 279 * 60_000;
    const baselines = { 'train:40570|101:30111': { f: earlier, l: earlier, s: earlier } };
    const [panel] = withSwings(trainHeadwayGroups([group('1', [train()])], '40570', () => '#fff'),
      baselines, 'train:40570', 3);
    expect(panel.arrivals[0].swing).toBeUndefined();
    expect(panel.arrivals[0].firstShownEpochMs).toBeUndefined();
    expect(panel.arrivals[0].ariaLabel).not.toMatch(/first shown/);
  });

  it('marks a train that got sooner', () => {
    const at = new Date(2026, 11, 6, 16, 4).getTime();
    const baselines = { 'train:40570|101:30111': { f: at + 3 * 60_000, l: at, s: at } };
    const [panel] = withSwings(trainHeadwayGroups([group('1', [train()])], '40570', () => '#fff'),
      baselines, 'train:40570', 3);
    expect(panel.arrivals[0].swing).toBe(-3);
  });
});

describe('the arrival shape', () => {
  const base = (): HeadwayArrival => ({
    id: 'a', countdown: '7', arrivalEpochMs: 0, destNm: 'Harrison', status: '', flag: '', note: null,
    distance: '1.4 mi', link: null, ariaLabel: ''
  });

  it('shows two digits on the first arrival and the plain count on later ones', () => {
    expect(arrivalFigure(base(), true)).toEqual({ value: '07', unit: true });
    expect(arrivalFigure(base(), false)).toEqual({ value: '7', unit: true });
  });

  it('writes a word with no unit where there is no count', () => {
    expect(arrivalFigure({ ...base(), countdown: 'DUE' }, false)).toEqual({ value: 'DUE', unit: false });
    expect(arrivalFigure({ ...base(), countdown: 'DUE' }, true)).toEqual({ value: '00', unit: true });
    expect(arrivalFigure({ ...base(), countdown: 'DLY' }, false)).toEqual({ value: 'DLY', unit: false });
    expect(arrivalFigure({ ...base(), countdown: 'TMRW', day: 'Tomorrow' }, true)).toEqual({ value: 'Tomorrow', unit: false });
    expect(arrivalFigure({ ...base(), countdown: 'TMRW', day: 'Tomorrow' }, false)).toEqual({ value: 'TMRW', unit: false });
  });

  it('says why in one sentence, leaving out what the scheduled tag already says', () => {
    expect(arrivalReason({ ...base(), schedule: '6 min behind schedule', note: 'Short trip, may end early' }))
      .toBe('6 min behind schedule. Short trip, may end early.');
    expect(arrivalReason({ ...base(), status: 'scheduled', note: 'Scheduled time, not live' })).toBe('');
    expect(arrivalReason({ ...base(), note: 'Tracking fault, may not be running' })).toBe('Tracking fault, may not be running.');
    expect(arrivalReason(base())).toBe('');
  });

  it('puts the distance and the ride under the first arrival, each only when there is one', () => {
    const reaching = { ...base(), destination: { name: 'Clark & Chicago', epochMs: 0, rideMinutes: 17 } };
    expect(heroMeta(reaching, true)).toBe('1.4 mi away, 17 min ride');
    expect(heroMeta(reaching, false)).toBe('17 min ride');
    expect(heroMeta(base(), true)).toBe('1.4 mi away');
    expect(heroMeta({ ...base(), distance: '' }, true)).toBe('');
  });
});
