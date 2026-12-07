import { Injectable, signal, effect, computed, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'theme-preference';

/** A colour and a tiled CSS image, painted on <html>. */
export interface PageGround {
  colour: string;
  texture: string;
  /** One background-repeat per layer of `texture`; every layer tiles when left out. */
  repeat?: string;
  /** One background-size per layer of `texture`; `auto` when left out. */
  size?: string;
  /** One background-position per layer of `texture`; `0% 0%` when left out. */
  position?: string;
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
        const root = document.documentElement.style;
        if (ground) {
          root.setProperty('--page-ground', ground.colour);
          root.setProperty('--page-texture', ground.texture);
        } else {
          root.removeProperty('--page-ground');
          root.removeProperty('--page-texture');
        }
        if (ground?.repeat) {
          root.setProperty('--page-repeat', ground.repeat);
        } else {
          root.removeProperty('--page-repeat');
        }
        for (const [name, value] of [['--page-size', ground?.size], ['--page-position', ground?.position]] as const) {
          if (value) {
            root.setProperty(name, value);
          } else {
            root.removeProperty(name);
          }
        }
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
