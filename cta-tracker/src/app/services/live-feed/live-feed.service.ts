import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Injectable, Injector, PLATFORM_ID, Signal, WritableSignal, computed, effect, inject, signal, untracked
} from '@angular/core';
import { environment } from '../../../environments/environment';
import { BustimeResponse } from '../../busResponse';
import { TrainApiResponse } from '../../trainResponse';
import {
  MAX_TRAIN_STATIONS, mergeTrainShares, trainArrivalsStations, trainStationShare
} from '../../train-arrivals/destination-eta';
import { busArrivalsStops, busStopShare, mergeBusShares } from '../bus-destination';
import { EMPTY_FEED, FeedBook, FeedState, LIVE_MS, TICK_MS } from './live-feed';
import { MAX_BUS_STOPS, StopBatchOptions, StopBatcher, mergeStopStates } from './stop-batch';

/** A kind of arrivals request whose stops go out batched with every other screen's. */
interface StopKind {
  readonly prefix: string;
  readonly stopsOf: (url: string) => string[] | null;
  readonly options: StopBatchOptions;
  readonly batcher: StopBatcher;
  readonly cells: Map<string, WritableSignal<FeedState>>;
}

/** A batch-held URL: which kind, and the stops it names. */
interface Batched {
  readonly kind: StopKind;
  readonly stops: string[];
}

export type FeedStatus = 'idle' | 'loading' | 'reloading' | 'resolved' | 'error';

/** One screen's view of a URL in the live feed; reads like Angular's `httpResource`. */
export interface LiveFeed<T> {
  readonly value: Signal<T | undefined>;
  readonly error: Signal<unknown>;
  readonly status: Signal<FeedStatus>;
  readonly isLoading: Signal<boolean>;
  /** When the answer on show landed (epoch ms), NaN before one. Anchor countdowns to this. */
  readonly receivedAt: Signal<number>;
  hasValue(): boolean;
  /** Asks again now, unless a request is already out. */
  reload(): void;
}

export interface WatchOptions {
  /** How often to ask while this screen holds the URL; Infinity for once. Default 30 s. */
  everyMs?: number;
  injector?: Injector;
}

/**
 * The one place the app asks CTA for live data. Screens `watch` a URL and every screen watching
 * the same URL shares one request and one answer; see `live-feed.ts` for when it asks. Live
 * arrivals on a clock go further (`stop-batch.ts`): every bus stop any screen holds is asked for in
 * one `/busstoparrivals` request of up to ten, every train station in one `/trainstoparrivals`
 * request of up to four, and each screen reads its own stops' share. Only in the browser: during
 * prerendering every feed stays idle.
 */
@Injectable({ providedIn: 'root' })
export class LiveFeedService {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly cells = new Map<string, WritableSignal<FeedState>>();
  private readonly book: FeedBook = new FeedBook(
    (url, done) => {
      const sub = this.http.get<unknown>(url).subscribe({
        next: body => done({ ok: true, body }),
        error: error => done({ ok: false, error })
      });
      return () => sub.unsubscribe();
    },
    () => Date.now(),
    (url, state) => {
      this.cells.get(url)?.set(state);
      this.kinds.forEach(kind => kind.batcher.answered(url, state));
    },
    url => {
      this.cells.delete(url);
      this.kinds.forEach(kind => kind.batcher.forget(url));
    }
  );
  private readonly kinds: StopKind[] = [
    this.stopKind(`${environment.ctaBaseURL}/busstoparrivals?stopId=`, busArrivalsStops, {
      maxStops: MAX_BUS_STOPS,
      urlFor: stops => `${environment.ctaBaseURL}/busstoparrivals?stopId=${stops.join(',')}`,
      share: (body, stop) => busStopShare(body as BustimeResponse, stop),
      merge: shares => mergeBusShares(shares as BustimeResponse[])
    }),
    this.stopKind(`${environment.ctaBaseURL}/trainstoparrivals?stopId=`, trainArrivalsStations, {
      maxStops: MAX_TRAIN_STATIONS,
      urlFor: stations => `${environment.ctaBaseURL}/trainstoparrivals?stopId=${stations.join(',')}`,
      share: (body, station) => trainStationShare(body as TrainApiResponse, station),
      merge: shares => mergeTrainShares(shares as TrainApiResponse[])
    })
  ];
  private timer: ReturnType<typeof setInterval> | undefined;
  private listening = false;

  /**
   * Follows the URL `url()` returns (none: idle) for as long as the calling component lives. Call
   * in an injection context, or pass `injector`.
   */
  watch<T>(url: () => string | undefined, options: WatchOptions = {}): LiveFeed<T> {
    const injector = options.injector ?? inject(Injector);
    const everyMs = options.everyMs ?? LIVE_MS;
    const current = signal<string | undefined>(undefined);
    const wanted = computed(() => this.browser ? url() : undefined);

    effect(onCleanup => {
      const next = wanted();
      if (!next) {
        current.set(undefined);
        return;
      }
      untracked(() => {
        const batched = this.batchable(next, everyMs);
        if (batched) {
          this.start();
          const id = batched.kind.batcher.hold(batched.stops, everyMs);
          current.set(next);
          onCleanup(() => batched.kind.batcher.release(id));
          return;
        }
        const id = this.acquire(next, everyMs);
        current.set(next);
        onCleanup(() => this.book.release(next, id));
      });
    }, { injector });

    const state = computed<FeedState>(() => {
      const at = current();
      if (!at) {
        return EMPTY_FEED;
      }
      const batched = this.batchable(at, everyMs);
      return batched
        ? mergeStopStates(batched.stops.map(stop => this.stopCell(batched.kind, stop)()), batched.kind.options.merge)
        : this.cells.get(at)?.() ?? EMPTY_FEED;
    });
    const status = computed<FeedStatus>(() => {
      const s = state();
      if (!current()) {
        return wanted() ? 'loading' : 'idle';
      }
      if (s.error) {
        return 'error';
      }
      if (s.value === undefined) {
        return 'loading';
      }
      return s.loading ? 'reloading' : 'resolved';
    });
    return {
      value: computed(() => state().value as T | undefined),
      error: computed(() => state().error),
      status,
      isLoading: computed(() => status() === 'loading' || status() === 'reloading'),
      receivedAt: computed(() => state().receivedAt),
      hasValue: () => state().value !== undefined,
      reload: () => {
        const at = untracked(current);
        const batched = at ? this.batchable(at, everyMs) : null;
        if (batched) {
          batched.kind.batcher.reload(batched.stops);
        } else if (at) {
          this.book.reload(at);
        }
      }
    };
  }

  /**
   * The stops of a live arrivals request, which go out batched with every other screen's; null for
   * anything else. A request asked once (the follow fallback's window) stays as it is.
   */
  private batchable(url: string, everyMs: number): Batched | null {
    if (!Number.isFinite(everyMs)) {
      return null;
    }
    const kind = this.kinds.find(k => url.startsWith(k.prefix));
    const stops = kind?.stopsOf(url);
    return kind && stops ? { kind, stops } : null;
  }

  private stopKind(prefix: string, stopsOf: (url: string) => string[] | null, options: StopBatchOptions): StopKind {
    const cells = new Map<string, WritableSignal<FeedState>>();
    const kind: StopKind = {
      prefix, stopsOf, options, cells,
      batcher: new StopBatcher(
        this.book,
        options,
        () => Date.now(),
        (stop, state) => this.stopCell(kind, stop).set(state),
        stop => cells.delete(stop),
        regroup => queueMicrotask(regroup)
      )
    };
    return kind;
  }

  private stopCell(kind: StopKind, stop: string): WritableSignal<FeedState> {
    let cell = kind.cells.get(stop);
    if (!cell) {
      cell = signal(kind.batcher?.state(stop) ?? EMPTY_FEED);
      kind.cells.set(stop, cell);
    }
    return cell;
  }

  private acquire(url: string, everyMs: number): number {
    if (!this.cells.has(url)) {
      this.cells.set(url, signal(this.book.state(url)));
    }
    this.start();
    return this.book.acquire(url, everyMs);
  }

  private visible(): boolean {
    return this.document.visibilityState !== 'hidden';
  }

  /** Starts the clock if it is stopped, and tells the book whether the app is on the screen. */
  private start(): void {
    this.book.setVisible(this.visible());
    if (!this.listening) {
      this.listening = true;
      this.document.addEventListener('visibilitychange', () => {
        this.book.setVisible(this.visible());
        if (this.visible()) {
          this.kinds.forEach(kind => kind.batcher.tick());
          this.book.tick(true);
        }
      });
    }
    if (this.timer === undefined) {
      this.timer = setInterval(() => {
        this.kinds.forEach(kind => kind.batcher.tick());
        this.book.tick(this.visible());
        if (!this.book.size && this.kinds.every(kind => !kind.batcher.size)) {
          clearInterval(this.timer);
          this.timer = undefined;
        }
      }, TICK_MS);
    }
  }
}
