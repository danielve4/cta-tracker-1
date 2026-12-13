import { describe, expect, it } from 'vitest';
import { busStopShare, mergeBusShares } from '../bus-destination';
import { BustimeResponse } from '../../busResponse';
import { FeedBook, FeedResult, FeedState, IDLE_KEEP_MS, LIVE_MS, TICK_MS } from './live-feed';
import { MAX_BUS_STOPS, StopBatcher, mergeStopStates } from './stop-batch';

const PREFIX = '/busstoparrivals?stopId=';

/** A bus answer naming one prediction per stop asked for. */
function answerFor(url: string): BustimeResponse {
  const stops = url.slice(PREFIX.length).split(',');
  return { prd: stops.map(stpid => ({ stpid, vid: `v${stpid}` })) } as unknown as BustimeResponse;
}

/** A batcher on a book on a hand-moved clock; requests stay out until answered. */
function setup(schedule?: (regroup: () => void) => void) {
  let now = 1_000_000;
  const sent: { url: string; at: number; answer: (r: FeedResult) => void }[] = [];
  let batcher: StopBatcher;
  const book: FeedBook = new FeedBook(
    (url, done) => {
      sent.push({ url, at: now, answer: done });
      return () => undefined;
    },
    () => now,
    (url, state) => batcher.answered(url, state),
    url => batcher.forget(url)
  );
  batcher = new StopBatcher(book, {
    maxStops: MAX_BUS_STOPS,
    urlFor: stops => PREFIX + stops.join(','),
    share: (body, stop) => busStopShare(body as BustimeResponse, stop),
    merge: shares => mergeBusShares(shares as BustimeResponse[])
  }, () => now, undefined, undefined, schedule);
  let answered = 0;
  const answerAll = () => {
    for (const r of sent.slice(answered)) {
      r.answer({ ok: true, body: answerFor(r.url) });
    }
    answered = sent.length;
  };
  const run = (ms: number) => {
    for (let t = 0; t < ms; t += TICK_MS) {
      now += TICK_MS;
      batcher.tick();
      book.tick(true);
      answerAll();
    }
  };
  const view = (stops: string[]): FeedState =>
    mergeStopStates(stops.map(stop => batcher.state(stop)), shares => mergeBusShares(shares as BustimeResponse[]));
  return { batcher, book, sent, answerAll, run, view, urls: () => sent.map(r => r.url) };
}

describe('StopBatcher', () => {
  it('asks for a two-bus trip and the stop screen in one request', () => {
    const { batcher, sent, answerAll, run, view } = setup();
    // A trip: eastbound 77 at Mobile to its getting-off stop, then southbound 50 at Belmont.
    batcher.hold(['15000', '15010'], LIVE_MS);
    batcher.hold(['5100', '5120'], LIVE_MS);
    answerAll();
    // The arrivals screen for the 77 at Mobile asks nothing new.
    const before = sent.length;
    batcher.hold(['15000'], LIVE_MS);
    expect(sent.length).toBe(before);
    expect(view(['15000']).value).toEqual({ prd: [{ stpid: '15000', vid: 'v15000' }] });
    run(5 * 60_000);
    // Each 30 s, one request names all four stops.
    expect(new Set(sent.slice(2).map(r => r.url))).toEqual(new Set([`${PREFIX}5100,5120,15000,15010`]));
    expect(sent.length - before).toBe(10);
  });

  it('hands each screen only its own stops, as if asked alone', () => {
    const { batcher, answerAll, view } = setup();
    batcher.hold(['1', '2'], LIVE_MS);
    batcher.hold(['3'], LIVE_MS);
    answerAll();
    expect(view(['3']).value).toEqual({ prd: [{ stpid: '3', vid: 'v3' }] });
    expect((view(['1', '2']).value as BustimeResponse).prd?.map(p => p.stpid)).toEqual(['1', '2']);
  });

  it('starts one request for screens that open together', () => {
    const queued: (() => void)[] = [];
    const { batcher, sent } = setup(regroup => queued.push(regroup));
    batcher.hold(['15000', '15010'], LIVE_MS);
    batcher.hold(['5100', '5120'], LIVE_MS);
    batcher.hold(['15000'], LIVE_MS);
    expect(sent.length).toBe(0);
    queued.forEach(regroup => regroup());
    expect(sent.map(r => r.url)).toEqual([`${PREFIX}5100,5120,15000,15010`]);
  });

  it('starts a request at once for a stop nobody asked for yet', () => {
    const { batcher, sent, answerAll } = setup();
    batcher.hold(['1'], LIVE_MS);
    answerAll();
    batcher.hold(['2'], LIVE_MS);
    expect(sent.map(r => r.url)).toEqual([`${PREFIX}1`, `${PREFIX}1,2`]);
  });

  it('regroups without asking again when a screen lets its stops go', () => {
    const { batcher, sent, answerAll, run } = setup();
    batcher.hold(['1'], LIVE_MS);
    const arrivals = batcher.hold(['2'], LIVE_MS);
    answerAll();
    const asked = sent.length;
    batcher.release(arrivals);
    run(TICK_MS);
    expect(sent.length).toBe(asked);
    expect(batcher.urls()).toEqual([`${PREFIX}1`]);
    // Next request when the last one is due, naming the stop still held.
    run(LIVE_MS);
    expect(sent.at(-1)!.url).toBe(`${PREFIX}1`);
    expect(sent.length).toBe(asked + 1);
  });

  it('keeps stops asked for when one screen hands them to the next', () => {
    const { batcher, sent, answerAll } = setup();
    const arrivals = batcher.hold(['1'], LIVE_MS);
    answerAll();
    batcher.release(arrivals);
    batcher.hold(['1'], LIVE_MS);
    expect(sent.length).toBe(1);
  });

  it('splits more than ten stops into requests of ten', () => {
    const { batcher } = setup();
    batcher.hold(Array.from({ length: 12 }, (_, i) => String(i + 1)), LIVE_MS);
    expect(batcher.urls()).toEqual([`${PREFIX}1,2,3,4,5,6,7,8,9,10`, `${PREFIX}11,12`]);
  });

  it('shows a stop at once while the request for a new one is out', () => {
    const { batcher, answerAll, view } = setup();
    batcher.hold(['1'], LIVE_MS);
    answerAll();
    batcher.hold(['1', '9'], LIVE_MS);
    const state = view(['1', '9']);
    expect((state.value as BustimeResponse).prd?.map(p => p.stpid)).toEqual(['1']);
    expect(state.loading).toBe(true);
  });

  it('forgets a stop nobody holds once its answer is too old to show', () => {
    const { batcher, answerAll, run } = setup();
    const id = batcher.hold(['1'], LIVE_MS);
    answerAll();
    batcher.release(id);
    run(IDLE_KEEP_MS + TICK_MS);
    expect(batcher.size).toBe(0);
  });

  it('reports a failed request to every stop it named', () => {
    const { batcher, sent, view } = setup();
    batcher.hold(['1', '2'], LIVE_MS);
    sent[0].answer({ ok: false, error: 'offline' });
    expect(view(['2']).error).toBe('offline');
  });
});

describe('mergeBusShares', () => {
  it('lists every prediction and each error once', () => {
    const shared = { stpid: undefined as unknown as string, msg: 'Transaction limit' };
    const merged = mergeBusShares([
      { prd: [{ stpid: '1' } as never], error: [shared] },
      { error: [{ stpid: '2', msg: 'No arrival times' }, shared] }
    ]);
    expect(merged.prd?.length).toBe(1);
    expect(merged.error).toEqual([shared, { stpid: '2', msg: 'No arrival times' }]);
  });
});
