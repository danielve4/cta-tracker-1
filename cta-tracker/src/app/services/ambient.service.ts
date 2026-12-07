import { DestroyRef, Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ThemeService } from './theme.service';
import { ambientGround } from './ambient/ambient';
import { AMBIENT_DEMOS, ambientDemo } from './ambient/styles';

/** Whether the page drifts through a colour for each month. On unless the rider turned it off. */
export const AMBIENT_MONTHS_KEY = 'ambient-months';
/** Whether the sun's light crosses the page through the day. On unless the rider turned it off. */
export const AMBIENT_DAYLIGHT_KEY = 'ambient-daylight';
/** Which background demo is shown (`ambient/styles/index.ts`). */
export const AMBIENT_STYLE_KEY = 'ambient-style';

/** How often the light is worked out again: the sun moves about 2.5 degrees in ten minutes. */
const TICK_MS = 10 * 60_000;

/**
 * The page's ambient ground everywhere but the arrivals screens, which paint their own wall over
 * it. Pure maths lives in `ambient/ambient.ts`; this only keeps the clock, the two switches and a
 * preview instant for Settings, and hands the result to ThemeService.
 */
@Injectable({ providedIn: 'root' })
export class AmbientService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly theme = inject(ThemeService);

  readonly months = signal<boolean>(this.load(AMBIENT_MONTHS_KEY));
  readonly daylight = signal<boolean>(this.load(AMBIENT_DAYLIGHT_KEY));
  /** The background demo being tried. */
  readonly style = signal<string>(this.loadStyle());
  readonly demos = AMBIENT_DEMOS;

  /** An instant to show instead of now, from Settings' preview; not saved. */
  readonly previewAt = signal<number | null>(null);

  private readonly now = signal(Date.now());
  readonly at = computed(() => this.previewAt() ?? this.now());

  /** Where the page is, for Settings' wording. */
  readonly state = computed(() =>
    ambientGround(this.at(), this.theme.resolvedTheme(), { months: this.months(), daylight: this.daylight() }));

  /** Off until AppComponent starts it after the first render, so the prerender stays neutral. */
  private readonly running = signal(false);

  constructor() {
    effect(() => {
      const months = this.months();
      const daylight = this.daylight();
      if (!this.running() || (!months && !daylight)) {
        this.theme.ambient.set(null);
        return;
      }
      const demo = ambientDemo(this.style());
      this.theme.ambient.set(demo.page(this.at(), this.theme.resolvedTheme(), { months, daylight }));
    });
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

  setStyle(id: string): void {
    this.style.set(ambientDemo(id).id);
    if (this.isBrowser) {
      localStorage.setItem(AMBIENT_STYLE_KEY, this.style());
    }
  }

  private loadStyle(): string {
    return ambientDemo(this.isBrowser ? localStorage.getItem(AMBIENT_STYLE_KEY) : null).id;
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
