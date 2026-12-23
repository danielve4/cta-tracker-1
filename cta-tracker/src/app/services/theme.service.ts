import { Injectable, signal, effect, computed, inject, untracked, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { AmbientLayer, layerCss } from './ambient/ambient';
import type { AirMotion } from './ambient/weather-style';
import { bakeLayers } from './texture/bake';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'theme-preference';

/** A colour and the layers over it, painted on <html>. */
export interface PageGround {
  colour: string;
  /** CSS images, top first. */
  layers: AmbientLayer[];
}

/** What the weather has in the air, and how it moves in. `key` is '' when the air is empty. */
export interface PageAir {
  key: string;
  motion: AirMotion;
}

/** The weather on its way in: its tiles as CSS lists, and where they come from. */
export interface MovingAir extends AirMotion {
  css: ReturnType<typeof layerCss>;
}

@Injectable({ providedIn: 'root' })
export class ThemeService {
  // Must be initialized before the signal fields below, which call into browser APIs.
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly preference = signal<ThemePreference>(this.loadPreference());

  private readonly systemPrefersDark = signal(
    this.isBrowser && window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  /**
   * What a screen paints edge to edge (the arrivals screens' wall: its colour and its plaster), or
   * null for the theme's own background. It goes on <html>, the one surface iOS Safari draws under
   * the status bar, behind its toolbar and in an overscroll (a fixed element stops at the bars), and
   * its colour goes in the theme-color meta.
   */
  readonly pageGround = signal<PageGround | null>(null);

  /**
   * The month's colour and the day's light, painted everywhere a screen has no ground of its own
   * (AmbientService), or null for the theme's flat background.
   */
  readonly ambient = signal<PageGround | null>(null);

  /** What is in the air on whichever ground is showing (AmbientService). */
  readonly air = signal<PageAir | null>(null);

  /**
   * The weather while it moves in, for WeatherAirComponent, or null. New weather falls or blows in
   * for a few seconds, then the page keeps it still, so nothing on the page moves for good. The
   * air's tiles are left off <html> meanwhile and put there by `settle`.
   */
  readonly moving = signal<MovingAir | null>(null);
  /** The air last shown, so it moves in when it changes and not on every screen. */
  private airShown = '';
  /** The ground to paint in full once the air has settled. */
  private settled: PageGround | null = null;
  /** The theme <html> was last painted for. */
  private wornFor: ResolvedTheme | null = null;
  /** Counts paints: a page whose tiles land after a newer one's is dropped. */
  private turn = 0;

  readonly resolvedTheme = computed<ResolvedTheme>(() => {
    const pref = this.preference();
    if (pref === 'system') {
      return this.systemPrefersDark() ? 'dark' : 'light';
    }
    return pref;
  });

  readonly isDark = computed(() => this.resolvedTheme() === 'dark');

  constructor() {
    // Browser-only: the prerender/server platform has no document/matchMedia, and the
    // inline script in index.html already sets data-theme at runtime before paint.
    if (this.isBrowser) {
      effect(() => {
        const theme = this.resolvedTheme();
        document.documentElement.setAttribute('data-theme', theme);

        const ambient = this.ambient();
        const ground = this.pageGround() ?? ambient;
        const air = this.air();
        untracked(() => void this.paint(ground, air));
        const root = document.documentElement.style;
        if (ambient) {
          root.setProperty('--ambient-ground', ambient.colour);
          document.documentElement.setAttribute('data-ambient', '');
        } else {
          root.removeProperty('--ambient-ground');
          document.documentElement.removeAttribute('data-ambient');
        }

        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
          meta.setAttribute('content', ground?.colour ?? (theme === 'dark' ? '#000000' : '#f5f5f7'));
        }
      });

      window.matchMedia('(prefers-color-scheme: dark)')
        .addEventListener('change', (e) => {
          this.systemPrefersDark.set(e.matches);
        });
    }
  }

  /** Paints a ground on <html>, its tiles baked first, and lets new weather move in. */
  private async paint(ground: PageGround | null, air: PageAir | null): Promise<void> {
    const turn = ++this.turn;
    const theme = untracked(this.resolvedTheme);
    if (ground && this.wornFor !== theme) {
      // The first page, and a change of theme, get their colour at once; the marks follow when baked.
      this.wear(ground.colour, ground.layers.filter(layer => !layer.image.startsWith('url(')));
      this.wornFor = theme;
    }
    const layers = ground ? await bakeLayers(ground.layers) : [];
    if (turn !== this.turn) {
      return;
    }
    if (!ground) {
      this.settled = null;
      this.moving.set(null);
      this.wear(null, []);
      return;
    }
    const still = layers.filter(layer => !layer.air);
    const key = still.length < layers.length ? air?.key ?? '' : '';
    const arriving = key !== '' && key !== this.airShown && this.canMove();
    const underWay = this.moving() !== null && key !== '' && key === this.airShown;
    this.airShown = key;
    if (arriving || underWay) {
      this.settled = { colour: ground.colour, layers };
      this.wear(ground.colour, still);
      if (arriving) {
        this.moving.set({ ...air!.motion, css: layerCss(layers.filter(layer => layer.air)) });
      }
      return;
    }
    this.settled = null;
    this.moving.set(null);
    this.wear(ground.colour, layers);
  }

  /** The weather has come to rest: the page takes it over, drawn exactly where it stopped. */
  settle(): void {
    if (this.settled) {
      this.wear(this.settled.colour, this.settled.layers);
      this.settled = null;
    }
    this.moving.set(null);
  }

  private canMove(): boolean {
    return document.visibilityState === 'visible' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private wear(colour: string | null, layers: AmbientLayer[]): void {
    const root = document.documentElement.style;
    const names = ['--page-ground', '--page-texture', '--page-repeat', '--page-position', '--page-size'];
    const css = layerCss(layers);
    [colour, css.texture, css.repeat, css.position, css.size].forEach((value, i) =>
      colour && value ? root.setProperty(names[i], value) : root.removeProperty(names[i]));
  }

  setPreference(pref: ThemePreference): void {
    this.preference.set(pref);
    if (this.isBrowser) {
      localStorage.setItem(STORAGE_KEY, pref);
    }
  }

  toggle(): void {
    const next = this.resolvedTheme() === 'dark' ? 'light' : 'dark';
    this.setPreference(next);
  }

  private loadPreference(): ThemePreference {
    if (!this.isBrowser) {
      return 'system';
    }
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored;
    }
    return 'system';
  }
}
