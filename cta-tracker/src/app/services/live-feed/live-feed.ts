/**
 * The live feed's bookkeeping, Angular-free so it can be unit-tested on a faked clock.
 *
 * One entry per request URL. Every screen that wants the same URL shares the entry, so one answer
 * from CTA serves all of them. An entry is fetched while at least one screen holds it, on the
 * shortest cadence any of them asked for, never twice at once, and never while the app is hidden
 * (a reload asked then waits for it to come back).
 * An entry nobody holds is kept a short while (`IDLE_KEEP_MS`, or its cadence if shorter) so the
 * next screen can show it at once, then dropped. Nothing is kept longer than its cadence: a screen
 * that comes back later starts from a fresh request, as it did before the feed existed.
 *
 * `LiveFeedService` (`live-feed.service.ts`) wires this to Angular's HttpClient and signals.
 */

/** How often the feed looks for entries that are due. */
export const TICK_MS = 5_000;

/**
 * How early an entry may be fetched before its cadence is up, so a 30 s entry lands on the tick
 * nearest 30 s rather than always on the one after it.
 */
export const EARLY_MS = TICK_MS / 2;

/** How long an entry nobody holds stays usable, at most. */
export const IDLE_KEEP_MS = 30_000;

/** The cadence of live arrivals and following, as every screen used before the feed. */
export const LIVE_MS = 30_000;

/** What a screen sees of one URL. */
export interface FeedState {
  /** The last good answer, or undefined before one (or after an error). */
  readonly value: unknown;
  /** Why the last request failed; undefined when it did not. */
  readonly error: unknown;
  /** A request for this URL is out. */
  readonly loading: boolean;
  /** When the last good answer landed (epoch ms), NaN before one. */
  readonly receivedAt: number;
}

export const EMPTY_FEED: FeedState = { value: undefined, error: undefined, loading: false, receivedAt: NaN };

export type FeedResult = { ok: true; body: unknown } | { ok: false; error: unknown };

/** Sends one request and calls `done` once with its outcome. Returns a way to cancel it. */
export type FeedTransport = (url: string, done: (result: FeedResult) => void) => () => void;

interface Entry {
  readonly url: string;
  /** Holder id to the cadence it asked for. */
  readonly holders: Map<number, number>;
  /** When the last request went out, NaN before one. */
  startedAt: number;
  /** The book's number for the last request, 0 before one; later requests always number higher. */
  seq: number;
  /** The shortest cadence asked for while anyone last held it. */
  everyMs: number;
  cancel: (() => void) | undefined;
  /** A reload asked for while the app was hidden, kept for when it comes back. */
  reloadWanted: boolean;
  state: FeedState;
}

export class FeedBook {
  private readonly entries = new Map<string, Entry>();
  private nextId = 1;
  private nextSeq = 1;
  /** Whether the app is on the screen; while it is not, nothing is asked, new URLs included. */
  private visible = true;

  constructor(
    private readonly transport: FeedTransport,
    private readonly now: () => number,
    private readonly notify: (url: string, state: FeedState) => void = () => undefined,
    private readonly dropped: (url: string) => void = () => undefined
  ) {}

  /** Number of URLs the book knows, held or not. */
  get size(): number {
    return this.entries.size;
  }

  state(url: string): FeedState {
    return this.entries.get(url)?.state ?? EMPTY_FEED;
  }

  /** Holders of a URL, for tests and diagnostics. */
  holders(url: string): number {
    return this.entries.get(url)?.holders.size ?? 0;
  }

  /** When `url` was last asked for (epoch ms), NaN before it was. */
  askedAt(url: string): number {
    return this.entries.get(url)?.startedAt ?? NaN;
  }

  /**
   * The number of the last request for `url`, 0 before one. Every request the book sends numbers
   * higher than all before it, so two sent in the same millisecond can still be put in order.
   */
  requestSeq(url: string): number {
    return this.entries.get(url)?.seq ?? 0;
  }

  /** Says whether the app is on the screen. While hidden nothing is asked, not even a new URL. */
  setVisible(visible: boolean): void {
    this.visible = visible;
  }

  /**
   * Starts holding `url` at `everyMs` (Infinity for once, while held). Fetches it now unless an
   * answer still fresh enough, or a request already out, can serve it, or the app is hidden (then
   * the first tick after it comes back asks). Returns the holder id.
   * `askedAt`, for a URL the book does not know yet, says its answers are already in hand from a
   * request sent then (the stop batches regrouping stops they already asked for), so it is first
   * asked when that request's cadence is up rather than now.
   */
  acquire(url: string, everyMs: number, askedAt = NaN): number {
    const id = this.nextId++;
    let entry = this.entries.get(url);
    if (!entry) {
      entry = { url, holders: new Map(), startedAt: askedAt, seq: 0, everyMs, cancel: undefined, reloadWanted: false, state: EMPTY_FEED };
      this.entries.set(url, entry);
    } else if (!entry.holders.size && !entry.cancel && !this.fresh(entry)) {
      // Nobody held it and its answer is older than anyone would keep it: start over.
      entry.startedAt = NaN;
      this.setState(entry, EMPTY_FEED);
    }
    entry.holders.set(id, everyMs);
    entry.everyMs = shortest(entry);
    if (this.visible && Number.isNaN(entry.startedAt) && !entry.cancel) {
      this.fetch(entry);
    }
    return id;
  }

  /** Stops one holder holding `url`. The entry stays a short while for the next screen. */
  release(url: string, id: number): void {
    const entry = this.entries.get(url);
    if (!entry || !entry.holders.delete(id)) {
      return;
    }
    if (entry.holders.size) {
      entry.everyMs = shortest(entry);
    }
  }

  /**
   * Asks for `url` now, unless a request for it is already out (it serves this ask too). While the
   * app is hidden the ask waits for the first tick after it comes back, a once-only URL's too,
   * since no cadence would ask for that one again.
   */
  reload(url: string): void {
    const entry = this.entries.get(url);
    if (!entry || entry.cancel) {
      return;
    }
    if (this.visible) {
      this.fetch(entry);
    } else {
      entry.reloadWanted = true;
    }
  }

  /**
   * Fetches what is due, if the app is on the screen, and drops entries nobody has held for long.
   * Call every `TICK_MS`, and once more when the app comes back to the screen.
   */
  tick(visible: boolean): void {
    this.visible = visible;
    const now = this.now();
    for (const entry of [...this.entries.values()]) {
      if (!entry.holders.size) {
        if (!entry.cancel && !this.fresh(entry)) {
          this.entries.delete(entry.url);
          this.dropped(entry.url);
        }
      } else if (visible && this.due(entry, now)) {
        this.fetch(entry);
      }
    }
  }

  private due(entry: Entry, now: number): boolean {
    if (entry.cancel) {
      return false;
    }
    if (Number.isNaN(entry.startedAt) || entry.reloadWanted) {
      return true;
    }
    return Number.isFinite(entry.everyMs) && now - entry.startedAt >= entry.everyMs - EARLY_MS;
  }

  /** Whether an entry nobody holds can still be shown as it is. */
  private fresh(entry: Entry): boolean {
    return !Number.isNaN(entry.startedAt) &&
      this.now() - entry.startedAt < Math.min(entry.everyMs, IDLE_KEEP_MS);
  }

  private fetch(entry: Entry): void {
    entry.startedAt = this.now();
    entry.seq = this.nextSeq++;
    entry.reloadWanted = false;
    this.setState(entry, { ...entry.state, loading: true });
    let settled = false;
    const cancel = this.transport(entry.url, result => {
      settled = true;
      entry.cancel = undefined;
      this.setState(entry, result.ok
        ? { value: result.body, error: undefined, loading: false, receivedAt: this.now() }
        : { value: undefined, error: result.error, loading: false, receivedAt: entry.state.receivedAt });
    });
    if (!settled) {
      entry.cancel = cancel;
    }
  }

  private setState(entry: Entry, state: FeedState): void {
    entry.state = state;
    this.notify(entry.url, state);
  }
}

function shortest(entry: Entry): number {
  return Math.min(...entry.holders.values());
}
