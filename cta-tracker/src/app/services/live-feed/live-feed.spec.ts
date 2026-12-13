import { describe, expect, it } from 'vitest';
import { EARLY_MS, FeedBook, FeedResult, IDLE_KEEP_MS, LIVE_MS, TICK_MS } from './live-feed';

/** A book on a hand-moved clock whose requests stay out until answered. */
function setup() {
  let now = 1_000_000;
  const sent: { url: string; at: number; answer: (r: FeedResult) => void; canceled: boolean }[] = [];
  const dropped: string[] = [];
  const book = new FeedBook(
    (url, done) => {
      const request = { url, at: now, answer: done, canceled: false };
      sent.push(request);
      return () => { request.canceled = true; };
    },
    () => now,
    undefined,
    url => dropped.push(url)
  );
  const answerAll = (body: unknown = { ok: 1 }) => {
    for (const r of sent) {
      if (!r.canceled) {
        r.answer({ ok: true, body });
      }
    }
  };
  /** Moves the clock in ticks, answering every request at once. */
  const run = (ms: number, visible = true) => {
    for (let t = 0; t < ms; t += TICK_MS) {
      now += TICK_MS;
      book.tick(visible);
      answerAll();
    }
  };
  return { book, sent, dropped, answerAll, run, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe('FeedBook', () => {
  it('fetches a URL once however many screens hold it', () => {
    const { book, sent } = setup();
    book.acquire('/a', LIVE_MS);
    book.acquire('/a', LIVE_MS);
    book.acquire('/a', LIVE_MS);
    expect(sent.length).toBe(1);
    expect(book.holders('/a')).toBe(3);
  });

  it('refreshes about every 30 s while held', () => {
    const { book, sent, run, answerAll } = setup();
    book.acquire('/a', LIVE_MS);
    answerAll();
    run(5 * 60_000);
    // 1 at the start and one per 30 s after it.
    expect(sent.length).toBe(11);
    const gaps = sent.slice(1).map((r, i) => r.at - sent[i].at);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(LIVE_MS - EARLY_MS);
      expect(gap).toBeLessThanOrEqual(LIVE_MS + TICK_MS);
    }
  });

  it('uses the shortest cadence its holders asked for', () => {
    const { book, sent, run, answerAll } = setup();
    book.acquire('/a', 90_000);
    book.acquire('/a', LIVE_MS);
    answerAll();
    run(60_000);
    expect(sent.length).toBe(3);
  });

  it('goes back to the longer cadence once the faster holder lets go', () => {
    const { book, sent, run, answerAll } = setup();
    book.acquire('/a', 90_000);
    const fast = book.acquire('/a', LIVE_MS);
    answerAll();
    book.release('/a', fast);
    run(85_000);
    expect(sent.length).toBe(1);
    run(10_000);
    expect(sent.length).toBe(2);
  });

  it('never sends a second request while one is out', () => {
    const { book, sent, advance } = setup();
    book.acquire('/a', LIVE_MS);
    advance(60_000);
    book.tick(true);
    book.reload('/a');
    expect(sent.length).toBe(1);
  });

  it('fetches a once-only URL once, and again only on reload', () => {
    const { book, sent, run, answerAll } = setup();
    book.acquire('/a', Infinity);
    answerAll();
    run(10 * 60_000);
    expect(sent.length).toBe(1);
    book.reload('/a');
    expect(sent.length).toBe(2);
  });

  it('asks nothing while the app is hidden and catches up when it comes back', () => {
    const { book, sent, run, answerAll } = setup();
    book.acquire('/a', LIVE_MS);
    answerAll();
    run(5 * 60_000, false);
    expect(sent.length).toBe(1);
    book.tick(true);
    expect(sent.length).toBe(2);
  });

  it('asks nothing for a URL first held while the app is hidden, until it comes back', () => {
    const { book, sent } = setup();
    book.tick(false);
    book.acquire('/a', LIVE_MS);
    expect(sent.length).toBe(0);
    book.tick(true);
    expect(sent.length).toBe(1);
  });

  it('asks at once for a new URL held while the app is on the screen', () => {
    const { book, sent } = setup();
    book.setVisible(false);
    book.setVisible(true);
    book.acquire('/a', LIVE_MS);
    expect(sent.length).toBe(1);
  });

  it('holds a reload asked while the app is hidden until it comes back, even for a once-only URL', () => {
    const { book, sent, answerAll } = setup();
    book.acquire('/a', Infinity);
    answerAll();
    book.tick(false);
    book.reload('/a');
    expect(sent.length).toBe(1);
    book.tick(false);
    expect(sent.length).toBe(1);
    book.tick(true);
    expect(sent.length).toBe(2);
    answerAll();
    book.tick(true);
    expect(sent.length).toBe(2);
  });

  it('lets the next screen use a fresh answer nobody holds', () => {
    const { book, sent, answerAll, advance } = setup();
    const id = book.acquire('/a', LIVE_MS);
    answerAll({ n: 1 });
    book.release('/a', id);
    advance(10_000);
    book.acquire('/a', LIVE_MS);
    expect(sent.length).toBe(1);
    expect(book.state('/a').value).toEqual({ n: 1 });
  });

  it('starts over when the answer nobody held is older than its cadence', () => {
    const { book, sent, answerAll, advance } = setup();
    const id = book.acquire('/a', LIVE_MS);
    answerAll({ n: 1 });
    book.release('/a', id);
    advance(LIVE_MS);
    book.acquire('/a', LIVE_MS);
    expect(sent.length).toBe(2);
    expect(book.state('/a').value).toBeUndefined();
    expect(book.state('/a').loading).toBe(true);
  });

  it('keeps a once-only answer nobody holds no longer than IDLE_KEEP_MS', () => {
    const { book, sent, answerAll, advance } = setup();
    const id = book.acquire('/a', Infinity);
    answerAll();
    book.release('/a', id);
    advance(IDLE_KEEP_MS);
    book.acquire('/a', Infinity);
    expect(sent.length).toBe(2);
  });

  it('drops entries nobody holds once they are stale', () => {
    const { book, dropped, answerAll, advance } = setup();
    const id = book.acquire('/a', LIVE_MS);
    answerAll();
    book.release('/a', id);
    book.tick(true);
    expect(dropped).toEqual([]);
    advance(LIVE_MS);
    book.tick(false);
    expect(dropped).toEqual(['/a']);
    expect(book.size).toBe(0);
  });

  it('a request still out serves a screen that comes back for it', () => {
    const { book, sent, advance } = setup();
    const id = book.acquire('/a', LIVE_MS);
    book.release('/a', id);
    advance(2 * LIVE_MS);
    book.acquire('/a', LIVE_MS);
    expect(sent.length).toBe(1);
  });

  it('records the answer, when it landed, and errors', () => {
    const { book, sent, advance, now } = setup();
    book.acquire('/a', LIVE_MS);
    advance(400);
    sent[0].answer({ ok: true, body: { n: 1 } });
    expect(book.state('/a')).toEqual({ value: { n: 1 }, error: undefined, loading: false, receivedAt: now() });
    book.reload('/a');
    expect(book.state('/a').loading).toBe(true);
    expect(book.state('/a').value).toEqual({ n: 1 });
    sent[1].answer({ ok: false, error: 'down' });
    expect(book.state('/a').value).toBeUndefined();
    expect(book.state('/a').error).toBe('down');
  });
});
