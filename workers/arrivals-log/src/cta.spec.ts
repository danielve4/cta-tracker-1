import { describe, expect, it } from 'vitest';
import { chicagoOffsetSeconds, parseBusTime, parseTrainTime, readBuses, readTrains } from './cta';

const WINTER = -6 * 3600;
const at = (iso: string) => Date.parse(iso) / 1000;

const eta = {
  staId: '40570', stpId: '30112', rn: '112', rt: 'Blue', destNm: 'Forest Park', trDr: '5',
  prdt: '2026-12-22T18:40:00', arrT: '2026-12-22T18:45:30', isApp: '0', isSch: '0', isDly: '0', isFlt: '0'
};
const prd = {
  tmstmp: '20261222 18:40', typ: 'A', stpid: '8389', vid: '1722', rt: '77', rtdir: 'Eastbound', des: 'Diversey',
  prdtm: '20261222 18:52', tatripid: '901', dly: false, dyn: 0
};

describe('Chicago time', () => {
  it('knows winter and summer', () => {
    expect(chicagoOffsetSeconds(at('2026-12-22T00:00:30Z'))).toBe(WINTER);
    expect(chicagoOffsetSeconds(at('2026-07-01T05:00:00Z'))).toBe(-5 * 3600);
  });

  it('reads both trackers as Chicago wall clock', () => {
    expect(parseTrainTime('2026-12-22T18:45:30', WINTER)).toBe(at('2026-12-23T00:45:30Z'));
    expect(parseBusTime('20261222 18:52', WINTER)).toBe(at('2026-12-23T00:52:00Z'));
    expect(parseBusTime('', WINTER)).toBeNull();
    expect(parseTrainTime(undefined, WINTER)).toBeNull();
  });
});

describe('trains', () => {
  const read = (body: unknown) => readTrains(body, ['40570', '40790'], 'Blue', WINTER);

  it('reads one line at the stations asked for', () => {
    const answer = read({ ctatt: { errCd: '0', eta: [eta, { ...eta, rt: 'Brn', rn: '401' }] } });
    expect(answer?.stops).toEqual(['40570', '40790']);
    expect(answer?.sightings).toEqual([{
      stop: '40570', route: 'Blue', dir: '5', vehicle: '112', trip: '', dest: 'Forest Park',
      eta: at('2026-12-23T00:45:30Z'), live: true, delayed: false, canceled: false
    }]);
  });

  it('treats timetable trains and tracking faults as not live', () => {
    const answer = read({ ctatt: { errCd: '0', eta: [{ ...eta, isSch: '1' }, { ...eta, rn: '113', isFlt: '1' }] } });
    expect(answer?.sightings.map(sighting => sighting.live)).toEqual([false, false]);
  });

  it('knows an empty station from no answer', () => {
    expect(read({ ctatt: { errCd: '0' } })?.sightings).toEqual([]);
    expect(read({ ctatt: { errCd: '102', errNm: 'Daily limit exceeded' } })).toBeNull();
    expect(read({ error: 'Unable to reach CTA services.' })).toBeNull();
  });
});

describe('buses', () => {
  const read = (body: unknown) => readBuses(body, ['8389', '8390'], '77', WINTER);

  it('reads one route at the stops asked for', () => {
    const answer = read({ prd: [prd, { ...prd, rt: '50' }], error: [{ stpid: '8390', msg: 'No arrival times' }] });
    expect(answer?.sightings).toEqual([{
      stop: '8389', route: '77', dir: 'Eastbound', vehicle: '1722', trip: '901', dest: 'Diversey',
      eta: at('2026-12-23T00:52:00Z'), live: true, delayed: false, canceled: false
    }]);
  });

  it('reads every route when none is named', () => {
    const answer = readBuses({ prd: [prd, { ...prd, rt: '50', tatripid: '17' }] }, ['8389'], null, WINTER);
    expect(answer?.sightings.map(sighting => [sighting.route, sighting.trip])).toEqual([['77', '901'], ['50', '17']]);
  });

  it('keeps a cancellation and leaves out what CTA says not to show', () => {
    const answer = read({ prd: [{ ...prd, dyn: 1 }, { ...prd, tatripid: '902', dyn: 16 }] });
    expect(answer?.sightings.map(sighting => [sighting.trip, sighting.canceled])).toEqual([['901', true]]);
  });

  it('knows empty stops from no answer', () => {
    expect(read({ error: [{ stpid: '8389', msg: 'No arrival times' }, { stpid: '8390', msg: 'No service scheduled' }] })?.sightings).toEqual([]);
    expect(read({ error: [{ msg: 'Transaction limit for current day has been exceeded.' }] })).toBeNull();
    expect(read({ error: 'Unable to reach CTA services.' })).toBeNull();
  });
});
