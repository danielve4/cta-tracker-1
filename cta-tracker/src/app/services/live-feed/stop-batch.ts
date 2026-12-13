/**
 * Live arrivals for stops, asked for together. Bus Tracker answers up to ten stops in one request,
 * so every screen that wants a stop's arrivals (the stop's own screen and its destination, a trip's
 * boarding and getting-off stops, the trip pill) holds its stops here, and one request covers all
 * of them. A screen that wants a stop already being asked for costs no request at all.
 *
 * Angular-free and unit-tested; it sits on the same `FeedBook` as every other live request, so
 * batches keep its rules: the shortest cadence any holder asked for, never twice at once, nothing
 * while the app is hidden, nothing kept longer than its cadence.
 *
 * How the stops are grouped: every stop anyone holds, in order, `maxStops` to a request. A stop
 * nobody asked for before starts a request now, as opening a screen always did. A stop let go
 * regroups the rest without asking again: the regrouped request is first sent when the answer the
 * stops already have is due, so leaving a screen never costs a request either.
 */

import { EMPTY_FEED, FeedBook, FeedState, IDLE_KEEP_MS } from './live-feed';

/** Bus Tracker's limit, and the owner's: at most ten stops a request. */
export const MAX_BUS_STOPS = 10;

export interface StopBatchOptions {
  /** Most stops one request may name. */
  readonly maxStops: number;
  /** The request for these stops, in this order. */
  readonly urlFor: (stops: readonly string[]) => string;
  /** One stop's share of an answer for several, reading as if that stop had been asked alone. */
  readonly share: (body: unknown, stop: string) => unknown;
  /** Several stops' shares as one answer, for a screen that holds more than one. */
  readonly merge: (shares: readonly unknown[]) => unknown;
}

interface Holder {
  readonly stops: readonly string[];
  readonly everyMs: number;
}

interface Batch {
  readonly stops: readonly string[];
  readonly holderId: number;
  readonly everyMs: number;
}

export class StopBatcher {
  private readonly holders = new Map<number, Holder>();
  /** The requests in use now, by URL. */
  private batches = new Map<string, Batch>();
  /** Every batch URL whose answers may still land, to the stops it names. */
  private readonly named = new Map<string, readonly string[]>();
  private readonly states = new Map<string, FeedState>();
  /**
   * The book's number for the request behind each stop's answer (`FeedBook.requestSeq`). A stop
   * moved to a new batch can still hear from the old one; an answer from a request sent before the
   * one already shown is stale. Numbers, not send times, so two sent in one millisecond still order.
   */
  private readonly answeredSeq = new Map<string, number>();
  private nextId = 1;
  private dirty = false;
  /** A regroup is scheduled after a hold. */
  private pending = false;

  constructor(
    private readonly book: FeedBook,
    private readonly options: StopBatchOptions,
    private readonly now: () => number,
    private readonly notify: (stop: string, state: FeedState) => void = () => undefined,
    private readonly dropped: (stop: string) => void = () => undefined,
    /**
     * Runs a regroup after a hold. The app passes `queueMicrotask`, so screens that open together
     * (a trip's legs, a trip and the stop's own screen) start one request between them, not one each.
     */
    private readonly schedule: (regroup: () => void) => void = regroup => regroup()
  ) {}

  /** Number of stops with a state, held or not. */
  get size(): number {
    return this.states.size;
  }

  /** The requests in use now, for tests and diagnostics. */
  urls(): string[] {
    return [...this.batches.keys()];
  }

  state(stop: string): FeedState {
    return this.states.get(stop) ?? EMPTY_FEED;
  }

  /** Starts holding `stops` at `everyMs`. Returns the holder id. */
  hold(stops: readonly string[], everyMs: number): number {
    const id = this.nextId++;
    this.holders.set(id, { stops: [...new Set(stops)], everyMs });
    if (!this.pending) {
      this.pending = true;
      this.schedule(() => {
        if (this.pending) {
          this.regroup();
        }
      });
    }
    return id;
  }

  /**
   * Stops one holder holding its stops. The requests are regrouped on the next tick, not now, so a
   * screen that takes over the same stops as it opens (a trip after the stop it was planned from)
   * finds them still asked for.
   */
  release(id: number): void {
    if (this.holders.delete(id)) {
      this.dirty = true;
    }
  }

  /** Asks now for every request that names one of `stops`, unless it is already out. */
  reload(stops: readonly string[]): void {
    const wanted = new Set(stops);
    for (const [url, batch] of this.batches) {
      if (batch.stops.some(stop => wanted.has(stop))) {
        this.book.reload(url);
      }
    }
  }

  /** What the book said about one of its URLs; hands each stop its share when it is a batch. */
  answered(url: string, state: FeedState): void {
    const stops = this.named.get(url);
    if (!stops) {
      return;
    }
    const sent = this.book.requestSeq(url);
    for (const stop of stops) {
      const before = this.state(stop);
      const settles = !state.loading && (state.error !== undefined || state.value !== undefined);
      if (settles && sent < (this.answeredSeq.get(stop) ?? -Infinity)) {
        continue;
      }
      if (settles) {
        this.answeredSeq.set(stop, sent);
      }
      if (state.loading) {
        this.set(stop, { ...before, loading: true });
      } else if (state.error !== undefined) {
        this.set(stop, { value: undefined, error: state.error, loading: false, receivedAt: before.receivedAt });
      } else if (state.value !== undefined) {
        this.set(stop, {
          value: this.options.share(state.value, stop), error: undefined, loading: false,
          receivedAt: state.receivedAt
        });
      } else if (before.loading) {
        // The request was dropped before it answered.
        this.set(stop, { ...before, loading: false });
      }
    }
  }

  /** The book dropped a URL; its answers can no longer land. */
  forget(url: string): void {
    if (!this.batches.has(url)) {
      this.named.delete(url);
    }
  }

  /**
   * Regroups after a release, and drops stops nobody holds whose answer is too old to show. Call
   * on the book's tick, before it.
   */
  tick(): void {
    if (this.dirty || this.pending) {
      this.regroup();
    }
    const held = this.heldStops();
    const now = this.now();
    for (const [stop, state] of [...this.states]) {
      if (!held.has(stop) && !state.loading &&
          (state.value === undefined || !(now - state.receivedAt < IDLE_KEEP_MS))) {
        this.states.delete(stop);
        this.answeredSeq.delete(stop);
        this.dropped(stop);
      }
    }
  }

  private set(stop: string, state: FeedState): void {
    this.states.set(stop, state);
    this.notify(stop, state);
  }

  private heldStops(): Set<string> {
    return new Set([...this.holders.values()].flatMap(holder => holder.stops));
  }

  private regroup(): void {
    this.dirty = false;
    this.pending = false;
    const stops = [...this.heldStops()].sort(byStop);
    const everyMs = Math.min(...[...this.holders.values()].map(holder => holder.everyMs));
    const covered = new Map<string, string>();
    for (const [url, batch] of this.batches) {
      for (const stop of batch.stops) {
        covered.set(stop, url);
      }
    }
    const next = new Map<string, Batch>();
    for (let i = 0; i < stops.length; i += this.options.maxStops) {
      const group = stops.slice(i, i + this.options.maxStops);
      const url = this.options.urlFor(group);
      const kept = this.batches.get(url);
      if (kept && kept.everyMs === everyMs) {
        next.set(url, kept);
        continue;
      }
      // Stops already asked for keep their place on the clock: the regrouped request is first
      // sent when the oldest of their answers is due. A stop nobody asked for yet means now.
      const from = group.map(stop => covered.get(stop));
      const askedAt = kept || from.some(at => at === undefined)
        ? NaN
        : Math.min(...from.map(at => this.book.askedAt(at!)));
      for (const stop of group) {
        if (!this.states.has(stop)) {
          this.set(stop, EMPTY_FEED);
        }
      }
      this.named.set(url, group);
      next.set(url, { stops: group, everyMs, holderId: this.book.acquire(url, everyMs, askedAt) });
      // A new request goes out at once; its stops show they are being asked for.
      this.answered(url, this.book.state(url));
    }
    for (const [url, batch] of this.batches) {
      if (next.get(url) !== batch) {
        this.book.release(url, batch.holderId);
      }
    }
    this.batches = next;
  }
}

/**
 * Several stops' states as one, for a screen that holds them all. The first stop is the screen's
 * own (the stop on screen, a leg's boarding stop); the rest only add to it (a destination, a leg's
 * getting-off stop). So the first stop's answer decides: its failure is the screen's failure, even
 * when the others answered, and the answer is timed by when the first stop's landed, since that is
 * what the screen counts down from and what the merged answer's own clock (a train answer's
 * `tmst`) comes from.
 */
export function mergeStopStates(
  states: readonly FeedState[], merge: (shares: readonly unknown[]) => unknown
): FeedState {
  const [own] = states;
  if (!own) {
    return EMPTY_FEED;
  }
  const loading = states.some(state => state.loading || (state.value === undefined && state.error === undefined));
  if (own.value === undefined) {
    return own.error !== undefined
      ? { value: undefined, error: own.error, loading: own.loading, receivedAt: own.receivedAt }
      : { ...EMPTY_FEED, loading: true };
  }
  const answered = states.filter(state => state.value !== undefined);
  return {
    value: states.length === 1 ? own.value : merge(answered.map(state => state.value)),
    error: undefined,
    loading,
    receivedAt: own.receivedAt
  };
}

/** Stop ids in number order, so the same stops always make the same request. */
function byStop(a: string, b: string): number {
  return Number(a) - Number(b) || a.localeCompare(b);
}
