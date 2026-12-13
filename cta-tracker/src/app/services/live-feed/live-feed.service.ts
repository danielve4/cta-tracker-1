import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Injectable, Injector, PLATFORM_ID, Signal, WritableSignal, computed, effect, inject, signal, untracked
} from '@angular/core';
import { EMPTY_FEED, FeedBook, FeedState, LIVE_MS, TICK_MS } from './live-feed';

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
  /**
   * While a new URL's first answer is out, keep showing the last URL's answer when this says the
   * two ask the same question (a destination added to a stop's arrivals, say). Default: never.
   */
  hold?: (previousUrl: string, nextUrl: string) => boolean;
  injector?: Injector;
}

/**
 * The one place the app asks CTA for live data. Screens `watch` a URL and every screen watching
 * the same URL shares one request and one answer; see `live-feed.ts` for when it asks. Only in the
 * browser: during prerendering every feed stays idle.
 */
@Injectable({ providedIn: 'root' })
export class LiveFeedService {
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly cells = new Map<string, WritableSignal<FeedState>>();
  private readonly book = new FeedBook(
    (url, done) => {
      const sub = this.http.get<unknown>(url).subscribe({
        next: body => done({ ok: true, body }),
        error: error => done({ ok: false, error })
      });
      return () => sub.unsubscribe();
    },
    () => Date.now(),
    (url, state) => this.cells.get(url)?.set(state),
    url => this.cells.delete(url)
  );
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
    const held = signal<{ url: string; state: FeedState } | undefined>(undefined);
    const wanted = computed(() => this.browser ? url() : undefined);

    effect(onCleanup => {
      const next = wanted();
      if (!next) {
        current.set(undefined);
        return;
      }
      untracked(() => {
        const id = this.acquire(next, everyMs);
        current.set(next);
        onCleanup(() => {
          const last = this.cells.get(next)?.();
          if (options.hold && last && last.value !== undefined && !last.error) {
            held.set({ url: next, state: last });
          }
          this.book.release(next, id);
        });
      });
    }, { injector });

    const state = computed<FeedState>(() => {
      const at = current();
      return at ? this.cells.get(at)?.() ?? EMPTY_FEED : EMPTY_FEED;
    });
    /** The answer on show: this URL's, or the last URL's while this one's first answer is out. */
    const shown = computed<FeedState>(() => {
      const s = state();
      const h = held();
      const at = current();
      return s.value === undefined && !s.error && h && at && h.url !== at && options.hold?.(h.url, at)
        ? { ...h.state, loading: true }
        : s;
    });
    const status = computed<FeedStatus>(() => {
      const s = shown();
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
      value: computed(() => shown().value as T | undefined),
      error: computed(() => shown().error),
      status,
      isLoading: computed(() => status() === 'loading' || status() === 'reloading'),
      receivedAt: computed(() => shown().receivedAt),
      hasValue: () => shown().value !== undefined,
      reload: () => {
        const at = untracked(current);
        if (at) {
          this.book.reload(at);
        }
      }
    };
  }

  private acquire(url: string, everyMs: number): number {
    if (!this.cells.has(url)) {
      this.cells.set(url, signal(this.book.state(url)));
    }
    const id = this.book.acquire(url, everyMs);
    this.start();
    return id;
  }

  private visible(): boolean {
    return this.document.visibilityState !== 'hidden';
  }

  private start(): void {
    if (!this.listening) {
      this.listening = true;
      this.document.addEventListener('visibilitychange', () => {
        if (this.visible()) {
          this.book.tick(true);
        }
      });
    }
    if (this.timer === undefined) {
      this.timer = setInterval(() => {
        this.book.tick(this.visible());
        if (!this.book.size) {
          clearInterval(this.timer);
          this.timer = undefined;
        }
      }, TICK_MS);
    }
  }
}
