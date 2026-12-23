import { DestroyRef, Injectable, Injector, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { LiveFeedService } from './live-feed/live-feed.service';
import type { Weather } from './weather/weather';

/** Whether the page wears Chicago's weather. On unless the rider turned it off. */
export const AMBIENT_WEATHER_KEY = 'ambient-weather';

/** Stations report every five minutes to an hour, and the answer can be most of an hour old already. */
const WEATHER_EVERY_MS = 10 * 60_000;

const loadTools = async () => {
  const [reader, style] = await Promise.all([import('./weather/weather'), import('./ambient/weather-style')]);
  return { ...reader, ...style };
};
type WeatherTools = Awaited<ReturnType<typeof loadTools>>;

/**
 * The weather over Chicago now, from the National Weather Service, for the ambient background.
 *
 * A side channel, like the art and the alerts: it starts after the first render, no screen waits
 * for it, and with no usable answer the page is simply the page without weather. The newest reading
 * is held in memory only, until it is too old to say anything about the wait outside.
 */
@Injectable({ providedIn: 'root' })
export class WeatherService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly feed = inject(LiveFeedService);

  readonly on = signal<boolean>(!this.isBrowser || localStorage.getItem(AMBIENT_WEATHER_KEY) !== 'false');

  /**
   * What reads the answer and draws the weather, fetched once the first screen is up so that neither
   * weighs on opening the app. Null until then.
   */
  readonly tools = signal<WeatherTools | null>(null);
  private started = false;
  /** Which of STATIONS is asked: moves on when one has nothing usable. */
  private readonly station = signal(0);
  private readonly reading = signal<{ weather: Weather; at: number } | null>(null);
  private readonly now = signal(Date.now());

  /** The weather now, or null when it is off, not known yet or too old. */
  readonly current = computed<Weather | null>(() => {
    const reading = this.reading();
    const tools = this.tools();
    return this.on() && tools && reading && this.now() - reading.at <= tools.STALE_AFTER_MS ? reading.weather : null;
  });
  /** When the reading on show was taken (epoch ms), or null. */
  readonly takenAt = computed(() => (this.current() ? this.reading()!.at : null));

  /** Called once from AppComponent's afterNextRender, through AmbientService. */
  start(destroyRef: DestroyRef): void {
    if (!this.isBrowser || this.started) {
      return;
    }
    this.started = true;
    effect(() => {
      if (this.on() && !this.tools()) {
        void loadTools().then(tools => this.tools.set(tools), () => undefined);
      }
    }, { injector: this.injector });

    const answer = this.feed.watch<unknown>(() => {
      const tools = this.tools();
      return tools && this.on() ? tools.observationUrl(tools.STATIONS[this.station()]) : undefined;
    }, { everyMs: WEATHER_EVERY_MS, injector: this.injector });

    effect(() => {
      const status = answer.status();
      const tools = this.tools();
      if (!tools || (status !== 'resolved' && status !== 'error')) {
        return;
      }
      const reading = answer.hasValue() ? tools.readObservation(answer.value(), Date.now()) : null;
      if (reading) {
        this.reading.set(reading);
        this.now.set(Date.now());
      } else {
        // Ask the next one once. The last keeps being asked on the clock, so the page recovers by itself.
        this.station.update(i => Math.min(i + 1, tools.STATIONS.length - 1));
      }
    }, { injector: this.injector });

    // Only so that a reading goes stale while the feed has nothing newer.
    const timer = setInterval(() => this.now.set(Date.now()), WEATHER_EVERY_MS);
    destroyRef.onDestroy(() => clearInterval(timer));
  }

  toggle(): void {
    this.on.update(on => !on);
    if (this.isBrowser) {
      localStorage.setItem(AMBIENT_WEATHER_KEY, String(this.on()));
    }
  }
}
