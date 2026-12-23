import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { handleRequest, settingsFrom } from './index';
import { run, type RunDeps } from './run';
import { D1Store, type Database, type Statement } from './store';

// The real schema and the real SQL, on Node's own SQLite in place of D1.
const SCHEMA = readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');
const START = Date.parse('2026-12-23T00:40:00Z') / 1000;

function sqliteAsD1(sqlite: DatabaseSync): Database {
  const statement = (sql: string, values: unknown[] = []): Statement => ({
    bind: (...bound) => statement(sql, bound),
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values as never[]) as T[] }),
    run: async () => sqlite.prepare(sql).run(...values as never[])
  });
  return {
    prepare: sql => statement(sql),
    batch: async statements => {
      sqlite.exec('BEGIN');
      try {
        for (const each of statements) {
          await each.run();
        }
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

const chicago = (seconds: number) => new Date((seconds - 6 * 3600) * 1000).toISOString();
const trainTime = (seconds: number) => chicago(seconds).slice(0, 19);
const busTime = (seconds: number) => chicago(seconds).slice(0, 16).replace(/-/g, '').replace('T', ' ');

describe('one run a minute', () => {
  let sqlite: DatabaseSync;
  let store: D1Store;
  let clock: number;
  let asked: string[];
  /** What the API proxy does this minute. */
  let cta: { down: boolean; train: number | null; bus: number | null };
  let watch: Parameters<typeof settingsFrom>[0];

  const deps = (): RunDeps => ({
    store,
    settings: settingsFrom(watch),
    keepDays: 120,
    now: () => clock,
    ask: async path => {
      asked.push(path);
      if (cta.down) {
        return new Response('{"error":"Unable to reach CTA services."}', { status: 503 });
      }
      return Response.json(answerTo(path));
    }
  });

  function answerTo(path: string): unknown {
    if (path === '/traindata') {
      return { stopSequences: { 'Blue Line': { stops: ['40570', '40790'] } } };
    }
    if (path.startsWith('/buspatterns')) {
      return { ptr: [{ rtdir: 'Eastbound', pt: [{ seq: 1, typ: 'S', stpid: '8389' }] }] };
    }
    if (path.startsWith('/trainstoparrivals')) {
      const eta = cta.train === null ? [] : [{
        staId: '40570', rn: '112', rt: 'Blue', destNm: "O'Hare", trDr: '1', arrT: trainTime(cta.train), isSch: '0', isDly: '0', isFlt: '0'
      }];
      return { ctatt: { errCd: '0', eta } };
    }
    return cta.bus === null
      ? { error: [{ stpid: '8389', msg: 'No arrival times' }] }
      : { prd: [{ stpid: '8389', vid: '1722', rt: '77', rtdir: 'Eastbound', des: 'Diversey', prdtm: busTime(cta.bus), tatripid: '901', dly: false }] };
  }

  async function minutes(count: number, before: (minute: number) => void = () => {}) {
    for (let i = 0; i < count; i++) {
      before(i);
      await run(deps());
      clock += 60;
    }
  }

  const rows = () => sqlite.prepare('SELECT * FROM visits ORDER BY ended_at, stop').all() as Record<string, unknown>[];
  const status = async () => (await handleRequest(new Request('https://log.example/status'), store)).json();

  beforeEach(() => {
    sqlite = new DatabaseSync(':memory:');
    sqlite.exec(SCHEMA);
    store = new D1Store(sqliteAsD1(sqlite));
    clock = START;
    asked = [];
    cta = { down: false, train: null, bus: null };
    watch = { TRAIN_LINES: 'Blue', BUS_ROUTES: '77', BUS_STOPS_PER_DIRECTION: '10' };
  });

  it('saves a train and a bus that came, with what CTA had said', async () => {
    await minutes(13, minute => {
      cta.train = minute < 7 ? START + 6 * 60 : null;
      cta.bus = minute < 10 ? START + 9 * 60 : null;
    });
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toMatchObject({
      stop: '40570', route: 'Blue', dir: '1', vehicle: '112', dest: "O'Hare", outcome: 'arrived',
      arrived_at: START + 6 * 60, eta_20: null, eta_10: null, eta_5: START + 6 * 60, live_since: START, delayed: 0
    });
    expect(rows()[1]).toMatchObject({ stop: '8389', route: '77', trip: '901', outcome: 'arrived', eta_10: START + 9 * 60 });
  });

  it('asks for the list of stops once a day and the arrivals every minute', async () => {
    await minutes(3);
    expect(asked.filter(path => path === '/traindata')).toHaveLength(1);
    expect(asked.filter(path => path === '/trainstoparrivals?stopId=40570,40790')).toHaveLength(3);
    clock = START + 86_400;
    await minutes(1);
    expect(asked.filter(path => path === '/traindata')).toHaveLength(2);
  });

  it('keeps going, and says so, when CTA is down', async () => {
    await minutes(8, minute => {
      cta.down = minute === 2 || minute === 3;
      cta.train = minute < 5 ? START + 4 * 60 : null;
    });
    expect(rows()).toHaveLength(1);
    expect(await status()).toMatchObject({
      running: true, missedMinutes: 2, watching: { Blue: 2, 77: 1 }, saved: { arrived: 1, vanished: 0 },
      lastProblem: { what: 'Blue: /trainstoparrivals answered 503' }
    });
  });

  it('starts over after the Worker was stopped for a while', async () => {
    cta.train = START + 5 * 60;
    await minutes(2);
    clock += 30 * 60;
    cta.train = null;
    await minutes(3);
    expect(rows()).toEqual([]);
    expect(await status()).toMatchObject({ missedMinutes: 30, onTheWay: 0 });
  });

  it('watches nothing, without failing, until it has the list of stops', async () => {
    cta.down = true;
    await minutes(1);
    expect(await status()).toMatchObject({ watching: {}, lastProblem: { what: 'plan: /traindata answered 503' } });
    cta.down = false;
    await minutes(1);
    expect(await status()).toMatchObject({ watching: { Blue: 2, 77: 1 } });
  });

  it('watches named bus stops in one call, without asking for a route', async () => {
    watch = { BUS_STOPS: '8389, 8390' };
    await minutes(5, minute => { cta.bus = minute < 2 ? START + 60 : null; });
    expect(new Set(asked)).toEqual(new Set(['/busstoparrivals?stopId=8389,8390']));
    expect(rows()).toMatchObject([{ stop: '8389', route: '77', outcome: 'arrived' }]);
    expect(await status()).toMatchObject({ watching: { 'Bus stops': 2 } });
  });

  it('keeps what it saved when the stops change, and guesses nothing about a bus on its way', async () => {
    cta.bus = START + 60;
    await minutes(2);
    cta.bus = null;
    await minutes(2);
    cta.bus = START + 10 * 60;
    await minutes(2);
    watch = { TRAIN_LINES: 'Blue', BUS_STOPS: '1001' };
    cta.bus = null;
    await minutes(8);
    expect(rows()).toHaveLength(1);
    expect(await status()).toMatchObject({
      watching: { Blue: 2, 'Bus stops': 1 }, onTheWay: 0, saved: { arrived: 1, vanished: 0 }, missedMinutes: 0
    });
  });

  it('deletes what is older than it keeps', async () => {
    await minutes(5, minute => { cta.train = minute < 2 ? START + 60 : null; });
    expect(rows()).toHaveLength(1);
    clock = START + 121 * 86_400;
    await minutes(1);
    expect(rows()).toEqual([]);
  });
});

it('answers only /status, and only reads', async () => {
  const store = { load: async () => ({ state: null, plan: null }) };
  expect((await handleRequest(new Request('https://log.example/'), store)).status).toBe(404);
  expect((await handleRequest(new Request('https://log.example/status', { method: 'POST' }), store)).status).toBe(405);
  expect(await (await handleRequest(new Request('https://log.example/status'), store)).json()).toEqual({ running: false });
});
