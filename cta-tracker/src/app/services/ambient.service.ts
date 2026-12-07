import { DestroyRef, Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ThemeService } from './theme.service';
import { AmbientPage, ambientGround, ambientMoment, ambientPage } from './ambient/ambient';
import { MONTH_MOTIFS_STYLE, motifLayers } from './ambient/month-motifs';

/** Whether the page drifts through a colour and a pattern for each month. On unless the rider turned it off. */
export const AMBIENT_MONTHS_KEY = 'ambient-months';
/** Whether the sun's light crosses the page through the day. On unless the rider turned it off. */
export const AMBIENT_DAYLIGHT_KEY = 'ambient-daylight';

/** How often the light is worked out again: the sun moves about 2.5 degrees in ten minutes. */
const TICK_MS = 10 * 60_000;

/**
 * The page's ambient ground. Bus arrivals wear `page` as their room; train arrivals keep their own
 * wall and lay `motifs` over it, and their pageGround wins over this. Pure maths lives in `ambient/ambient.ts`; this only keeps the clock, the two switches and a
 * preview instant for Settings, and hands the result to ThemeService.
 */
@Injectable({ providedIn: 'root' })
export class AmbientService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly theme = inject(ThemeService);

  readonly months = signal<boolean>(this.load(AMBIENT_MONTHS_KEY));
  readonly daylight = signal<boolean>(this.load(AMBIENT_DAYLIGHT_KEY));

  /** An instant to show instead of now, from Settings' preview; not saved. */
  readonly previewAt = signal<number | null>(null);

  private readonly now = signal(Date.now());
  readonly at = computed(() => this.previewAt() ?? this.now());

  /** Where the page is, for Settings' wording. */
  readonly state = computed(() =>
    ambientGround(this.at(), this.theme.resolvedTheme(), { months: this.months(), daylight: this.daylight() }));

  /**
   * What the screens without a wall of their own wear, or null with both switches off. Bus arrivals
   * wear it too, so a bus stop's room is painted like the rest of the app.
   */
  readonly page = computed<AmbientPage | null>(() => {
    const months = this.months();
    const daylight = this.daylight();
    return months || daylight
      ? ambientPage(this.at(), this.theme.resolvedTheme(), { months, daylight }, MONTH_MOTIFS_STYLE)
      : null;
  });

  /**
   * The month's pattern alone, as CSS images top first, or null with Months off. Train arrivals lay
   * it over their own wall, which keeps the colour taken from the line's artwork.
   */
  readonly motifs = computed<string | null>(() => {
    if (!this.months()) {
      return null;
    }
    const layers = motifLayers(ambientMoment(this.at(), this.theme.resolvedTheme(), { months: true, daylight: false }));
    return layers.length ? layers.map(layer => layer.image).join(', ') : null;
  });

  /** Off until AppComponent starts it after the first render, so the prerender stays neutral. */
  private readonly running = signal(false);

  constructor() {
    effect(() => this.theme.ambient.set(this.running() ? this.page() : null));
  }

  /** Called once from AppComponent's afterNextRender. */
  start(destroyRef: DestroyRef): void {
    if (!this.isBrowser || this.running()) {
      return;
    }
    this.running.set(true);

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
