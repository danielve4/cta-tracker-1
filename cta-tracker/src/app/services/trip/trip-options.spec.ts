import { describe, expect, it } from 'vitest';
import type { Prd } from '../../busResponse';
import type { TrainApiResponse, TrainEta } from '../../trainResponse';
import {
  approachWords, busAlightFromArrivals, busApproach, busLegOptions, busRideProgress, trainAlightFromArrivals,
  trainApproach, trainLegOptions, trainRideProgress
} from './trip-options';
import type { TripLeg } from './trip';

const MIN = 60_000;
const RECEIVED = new Date(2026, 11, 7, 21, 0).getTime();

const busLeg: TripLeg = {
  mode: 'bus', route: '22', direction: 'Northbound',
  boardId: '1850', boardName: 'Clark & Division', alightId: '1860', alightName: 'Clark & Belmont'
};
const trainLeg: TripLeg = {
  mode: 'train', route: 'Brn', direction: '',
  boardId: '41320', boardName: 'Belmont', alightId: '40380', alightName: 'Clark/Lake'
};

function prd(stpid: string, vid: string, minutes: number, extra: Partial<Prd> = {}): Prd {
  const at = new Date(RECEIVED + minutes * MIN);
  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  return {
    tmstmp: '20261207 21:00', typ: 'A', stpnm: stpid, stpid, vid, dstp: 0, rt: '22', rtdd: '22',
    rtdir: 'Northbound', des: 'Howard', prdtm: `20261207 ${hh}:${mm}`, tablockid: '', tatripid: `trip-${vid}`,
    dly: false, prdctdn: minutes <= 1 ? 'DUE' : String(minutes), zone: '', ...extra
  };
}

function eta(staId: string, rn: string, minutes: number, extra: Partial<TrainEta> = {}): TrainEta {
  const at = new Date(RECEIVED + minutes * MIN);
  const iso = `2026-12-07T${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}:00`;
  return {
    staId, stpId: '', staNm: staId, stpDe: '', rn, rt: 'Brn', destSt: '', destNm: 'Loop', trDr: '5',
    prdt: '2026-12-07T21:00:00', arrT: iso, isApp: '0', isSch: '0', isDly: '0', isFlt: '0', flags: null, ...extra
  };
}

function trainResponse(etas: TrainEta[]): TrainApiResponse {
  return { ctatt: { tmst: '2026-12-07T21:00:00', errCd: '0', errNm: null, eta: etas } };
}

describe('bus legs', () => {
  it('lists the buses that stop here and reach the alight stop, soonest first', () => {
    const options = busLegOptions({
      prd: [
        prd('1850', '8002', 9), prd('1860', '8002', 21),
        prd('1850', '8001', 3), prd('1860', '8001', 15),
        prd('1850', '8004', 6), // sooner than a bus listed there, yet missing itself: a short trip
        prd('1850', '8003', 12) // later than every bus listed there: past where predictions reach
      ]
    }, busLeg, RECEIVED, RECEIVED);
    expect(options.map(o => o.vehicleId)).toEqual(['8001', '8002', '8003']);
    expect(options[0].boardEpochMs).toBe(RECEIVED + 3 * MIN);
    expect(options[0].alightEpochMs).toBe(RECEIVED + 15 * MIN);
    expect(options[2].alightEpochMs).toBeNaN();
  });

  it('keeps a bus listed only at the boarding stop when none is listed at the alight stop yet', () => {
    const options = busLegOptions({ prd: [prd('1850', '8001', 26)] }, busLeg, RECEIVED, RECEIVED);
    expect(options.map(o => o.vehicleId)).toEqual(['8001']);
    expect(options[0].alightEpochMs).toBeNaN();
  });

  it('leaves out other routes, the other direction and buses that will not pick up', () => {
    const options = busLegOptions({
      prd: [
        prd('1850', '1', 3, { rt: '36' }), prd('1860', '1', 15, { rt: '36' }),
        prd('1850', '2', 3, { rtdir: 'Southbound' }), prd('1860', '2', 15),
        prd('1850', '3', 4, { dyn: 1 }), prd('1860', '3', 16, { dyn: 1 }),
        prd('1850', '4', 5, { flagstop: 2 }), prd('1860', '4', 17)
      ]
    }, busLeg, RECEIVED, RECEIVED);
    expect(options).toEqual([]);
  });

  it('marks a due and a delayed bus', () => {
    const options = busLegOptions({
      prd: [
        prd('1850', '1', 1), prd('1860', '1', 12),
        prd('1850', '2', 6, { dly: true }), prd('1860', '2', 18)
      ]
    }, busLeg, RECEIVED, RECEIVED);
    expect(options.map(o => o.status)).toEqual(['due', 'delayed']);
  });

  it('counts the stops to go from following the bus', () => {
    const progress = busRideProgress([prd('1852', '1', 2), prd('1855', '1', 5), prd('1860', '1', 9)], busLeg, RECEIVED, RECEIVED);
    expect(progress).toEqual({ stopsLeft: 3, alightEpochMs: RECEIVED + 9 * MIN, nextStop: '1852' });
    expect(busRideProgress([prd('1870', '1', 2)], busLeg, RECEIVED, RECEIVED)).toBeNull();
  });

  it('notes when the bus followed has yet to reach the boarding stop, and counts from there', () => {
    const progress = busRideProgress(
      [prd('1840', '1', 2), prd('1850', '1', 6), prd('1855', '1', 9), prd('1860', '1', 13)], busLeg, RECEIVED, RECEIVED);
    expect(progress).toEqual({ stopsLeft: 2, alightEpochMs: RECEIVED + 13 * MIN, nextStop: '1840', boardEpochMs: RECEIVED + 6 * MIN });
  });

  it('falls back to the alight stop arrivals for the bus being ridden', () => {
    const response = { prd: [prd('1860', '7', 4), prd('1860', '8', 9)] };
    expect(busAlightFromArrivals(response, busLeg, '8', RECEIVED, RECEIVED))
      .toEqual({ stopsLeft: null, alightEpochMs: RECEIVED + 9 * MIN });
    expect(busAlightFromArrivals(response, busLeg, '9', RECEIVED, RECEIVED)).toBeNull();
  });
});

describe('train legs', () => {
  it('lists the runs that reach the alight station after this one', () => {
    const options = trainLegOptions(trainResponse([
      eta('41320', '401', 4), eta('40380', '401', 22),
      eta('41320', '402', 2), // the other way: never at Clark/Lake after Belmont
      eta('40380', '402', 1),
      eta('41320', '403', 9, { rt: 'P' }), eta('40380', '403', 25, { rt: 'P' })
    ]), trainLeg, RECEIVED);
    expect(options.map(o => o.vehicleId)).toEqual(['401']);
    expect(options[0].alightEpochMs - options[0].boardEpochMs).toBe(18 * MIN);
  });

  it('keeps a later run to the same terminal that is not listed at the alight station yet', () => {
    const options = trainLegOptions(trainResponse([
      eta('41320', '401', 4), eta('40380', '401', 22),
      eta('41320', '404', 21, { isSch: '1' }), // past how far ahead Clark/Lake is listed
      eta('41320', '405', 30, { destNm: 'Kimball' }), // the other way
      eta('41320', '406', 2) // earlier than one that gets there, so it does not
    ]), trainLeg, RECEIVED);
    expect(options.map(o => o.vehicleId)).toEqual(['401', '404']);
    expect(options[1].alightEpochMs).toBeNaN();
    expect(options[1].scheduled).toBe(true);
  });

  it('goes by the terminal, not the platform, which CTA mixes up near a terminal', () => {
    // Belmont (Blue) to Monroe, from CTA's answer on Dec 7: run 239 has yet to turn at O'Hare but is
    // listed on the O'Hare platform, headed for Forest Park.
    const blueLeg = { ...trainLeg, route: 'Blue', boardId: '40060', alightId: '40790' };
    const options = trainLegOptions(trainResponse([
      eta('40060', '239', 13, { rt: 'Blue', stpId: '30012', destNm: 'Forest Park' }),
      eta('40790', '239', 32, { rt: 'Blue', stpId: '30153', destNm: 'Forest Park' }),
      eta('40060', '224', 28, { rt: 'Blue', stpId: '30013', destNm: 'Forest Park', isSch: '1' }),
      eta('40060', '154', 44, { rt: 'Blue', stpId: '30012', destNm: "O'Hare" }),
      eta('40790', '154', 25, { rt: 'Blue', stpId: '30153', destNm: "O'Hare" })
    ]), blueLeg, RECEIVED);
    expect(options.map(o => o.vehicleId)).toEqual(['239', '224']);
  });

  it('keeps a train that the line order says gets there when CTA times none there, as at a terminal', () => {
    // O'Hare to Forest Park, from CTA's answer on Dec 8: Forest Park lists no train headed for itself.
    const terminalLeg = { ...trainLeg, route: 'Blue', boardId: '40890', alightId: '40390' };
    const response = trainResponse([
      eta('40890', '228', 20, { rt: 'Blue', stpId: '30172', destNm: 'Forest Park', isSch: '1' }),
      eta('40890', '236', 35, { rt: 'Blue', stpId: '30172', destNm: 'Forest Park', isSch: '1' })
    ]);
    expect(trainLegOptions(response, terminalLeg, RECEIVED)).toEqual([]);
    const options = trainLegOptions(response, terminalLeg, RECEIVED, headsign => headsign === 'Forest Park');
    expect(options.map(o => o.vehicleId)).toEqual(['228', '236']);
    expect(options.every(o => Number.isNaN(o.alightEpochMs))).toBe(true);
  });

  it('marks a scheduled or faulted run as from the timetable', () => {
    const options = trainLegOptions(trainResponse([
      eta('41320', '401', 4, { isSch: '1' }), eta('40380', '401', 22),
      eta('41320', '402', 7, { isFlt: '1' }), eta('40380', '402', 25),
      eta('41320', '403', 1, { isApp: '1' }), eta('40380', '403', 19)
    ]), trainLeg, RECEIVED);
    expect(options.map(o => [o.vehicleId, o.status, o.scheduled])).toEqual([
      ['403', 'due', false], ['401', 'scheduled', true], ['402', 'scheduled', true]
    ]);
  });

  it('has nothing for an error or an empty answer', () => {
    expect(trainLegOptions(undefined, trainLeg, RECEIVED)).toEqual([]);
    expect(trainLegOptions({ ctatt: { tmst: '', errCd: '501', errNm: 'x' } }, trainLeg, RECEIVED)).toEqual([]);
  });

  it('counts the stations to go from following the run', () => {
    const progress = trainRideProgress(trainResponse([eta('41000', '401', 3), eta('40380', '401', 8)]), trainLeg, RECEIVED);
    expect(progress).toEqual({ stopsLeft: 2, alightEpochMs: RECEIVED + 8 * MIN, nextStop: '41000' });
  });

  it('notes when the run followed has yet to reach the boarding station, and counts from there', () => {
    // Like run 227 on Dec 9: still at Irving Park, five stations before California.
    const progress = trainRideProgress(trainResponse([
      eta('41460', '401', 2), eta('41320', '401', 7), eta('41000', '401', 10), eta('40380', '401', 15)
    ]), trainLeg, RECEIVED);
    expect(progress).toEqual({ stopsLeft: 2, alightEpochMs: RECEIVED + 15 * MIN, nextStop: '41460', boardEpochMs: RECEIVED + 7 * MIN });
    // A Loop run listing the boarding station again after the alight one is past it already.
    const past = trainRideProgress(trainResponse([eta('41000', '401', 3), eta('40380', '401', 8), eta('41320', '401', 30)]), trainLeg, RECEIVED);
    expect(past?.boardEpochMs).toBeUndefined();
  });

  it('falls back to the alight station arrivals for the run being ridden', () => {
    const response = trainResponse([eta('40380', '401', 6), eta('40380', '402', 9)]);
    expect(trainAlightFromArrivals(response, trainLeg, '402', RECEIVED))
      .toEqual({ stopsLeft: null, alightEpochMs: RECEIVED + 9 * MIN });
  });
});

describe('a vehicle on its way to the boarding stop', () => {
  it('names the stop a bus heads to next and counts the stops before the boarding stop', () => {
    const prds = [prd('1846', '7', 1), prd('1848', '7', 3), prd('1850', '7', 5), prd('1860', '7', 12)];
    expect(busApproach(prds, busLeg)).toEqual({ nextStop: '1846', stopsAway: 2 });
    expect(busApproach([prd('1850', '7', 1)], busLeg)).toEqual({ nextStop: '1850', stopsAway: 0 });
    expect(busApproach([prd('1700', '7', 1)], busLeg)).toEqual({ nextStop: '1700', stopsAway: null });
    expect(busApproach([], busLeg)).toBeNull();
  });

  it('takes a Loop train\'s first listing of the boarding station', () => {
    const response = trainResponse([eta('40460', '401', 2), eta('41320', '401', 6), eta('41320', '401', 40)]);
    expect(trainApproach(response, trainLeg)).toEqual({ nextStop: '40460', stopsAway: 1 });
    expect(trainApproach(undefined, trainLeg)).toBeNull();
  });

  it('says it in words', () => {
    expect(approachWords({ nextStop: 'Clark/Lake', stopsAway: 2 }, 'Monroe')).toBe('Heading to Clark/Lake, 2 stops before Monroe');
    expect(approachWords({ nextStop: 'Washington', stopsAway: 1 }, 'Monroe')).toBe('Heading to Washington, 1 stop before Monroe');
    expect(approachWords({ nextStop: 'Monroe', stopsAway: 0 }, 'Monroe')).toBe('Next stop is Monroe');
    expect(approachWords({ nextStop: 'Rosemont', stopsAway: null }, 'Monroe')).toBe('Heading to Rosemont');
  });
});
