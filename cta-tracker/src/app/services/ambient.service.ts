import { DestroyRef, Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ThemeService } from './theme.service';
import { AmbientPage, AmbientStyle, ambientGround, ambientPage, lineGroundStyle } from './ambient/ambient';
import { MONTH_MOTIFS_STYLE } from './ambient/month-motifs';
import { Rgb } from './art/art-paint';
import type { Weather } from './weather/weather';
import { WeatherService } from './weather.service';

/** Whether the page drifts through a colour and a pattern for each month. On unless the rider turned it off. */
export const AMBIENT_MONTHS_KEY = 'ambient-months';
/** Whether the sun's light crosses the page through the day. On unless the rider turned it off. */
export const AMBIENT_DAYLIGHT_KEY = 'ambient-daylight';

/** How often the light is worked out again: the sun moves about 2.5 degrees in ten minutes. */
const TICK_MS = 10 * 60_000;

/**
 * The page's ambient ground. Bus arrivals wear `page` as their room and train arrivals wear
 * `linePage`, the same thing in their line's colour; their pageGround wins over this. Pure maths lives in `ambient/ambient.ts`; this only keeps the clock, the two switches and a
 * preview instant for Settings, and hands the result to ThemeService.
 */
@Injectable({ providedIn: 'root' })
export class AmbientService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly theme = inject(ThemeService);
  readonly weather = inject(WeatherService);

  readonly months = signal<boolean>(this.load(AMBIENT_MONTHS_KEY));
  readonly daylight = signal<boolean>(this.load(AMBIENT_DAYLIGHT_KEY));

  /** An instant to show instead of now, from Settings' preview; not saved. */
  readonly previewAt = signal<number | null>(null);

  /** Weather to show instead of what is outside, from the same preview; not saved either. */
  readonly previewWeather = signal<Weather | null>(null);

  private readonly now = signal(Date.now());
  readonly at = computed(() => this.previewAt() ?? this.now());

  /** Where the page is, for Settings' wording. */
  readonly state = computed(() =>
    ambientGround(this.at(), this.theme.resolvedTheme(), { months: this.months(), daylight: this.daylight() }));

  /**
   * The weather the page wears. Trying another day or hour shows it without today's, unless the
   * preview names a weather of its own. The weather is drawn on the ambient page, so with both the
   * other switches off there is nothing to wear it.
   */
  private readonly wearing = computed<Weather | null>(() => {
    if (!this.weather.on() || !(this.months() || this.daylight())) {
      return null;
    }
    return this.previewWeather() ?? (this.previewAt() === null ? this.weather.current() : null);
  });

  /** The month's pattern, over `base`'s ground, under the weather. */
  private styled(base: AmbientStyle): AmbientStyle {
    const weather = this.wearing();
    const tools = this.weather.tools();
    return weather && tools ? tools.weatherStyle(weather, base) : base;
  }

  /**
   * What the screens without a wall of their own wear, or null with both switches off. Bus arrivals
   * wear it too, so a bus stop's room is painted like the rest of the app.
   */
  readonly page = computed<AmbientPage | null>(() => {
    const months = this.months();
    const daylight = this.daylight();
    return months || daylight
      ? ambientPage(this.at(), this.theme.resolvedTheme(), { months, daylight }, this.styled(MONTH_MOTIFS_STYLE))
      : null;
  });

  /**
   * `page` with the ground in a train line's colour instead of the month's: the same pattern, light
   * and plaster as every other screen. Null with both switches off, or for a line with no colour.
   * Reads the signals, so a computed that calls it follows the clock, the switches and the theme.
   */
  linePage(line: Rgb | null | undefined): AmbientPage | null {
    const months = this.months();
    const daylight = this.daylight();
    return line && (months || daylight)
      ? ambientPage(this.at(), this.theme.resolvedTheme(), { months, daylight }, this.styled(lineGroundStyle(line, MONTH_MOTIFS_STYLE)))
      : null;
  }

  /** Off until AppComponent starts it after the first render, so the prerender stays neutral. */
  private readonly running = signal(false);

  constructor() {
    effect(() => {
      const weather = this.wearing();
      const tools = this.weather.tools();
      this.theme.air.set(weather && tools ? { key: tools.airKey(weather), motion: tools.airMotion(weather) } : null);
    });
    effect(() => this.theme.ambient.set(this.running() ? this.page() : null));
  }

  /** Called once from AppComponent's afterNextRender. */
  start(destroyRef: DestroyRef): void {
    if (!this.isBrowser || this.running()) {
      return;
    }
    this.running.set(true);
    this.weather.start(destroyRef);

    const tick = () => this.now.set(Date.now());
    const timer = setInterval(tick, TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    destroyRef.onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }

  toggleMonths(): void {
    this.months.update(on => !on);
    this.store(AMBIENT_MONTHS_KEY, this.months());
  }

  toggleDaylight(): void {
    this.daylight.update(on => !on);
    this.store(AMBIENT_DAYLIGHT_KEY, this.daylight());
  }

  private store(key: string, on: boolean): void {
    if (this.isBrowser) {
      localStorage.setItem(key, String(on));
    }
  }

  private load(key: string): boolean {
    return !this.isBrowser || localStorage.getItem(key) !== 'false';
  }
}
