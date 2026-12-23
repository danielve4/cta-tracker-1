import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ThemeService } from '../services/theme.service';

/**
 * New weather moving in, for the few seconds that takes: the same tiles the page is about to wear,
 * on a layer of their own that only slides (no repainting), behind everything. ThemeService decides
 * when; once it stops the page wears the tiles itself and this is gone, so an open page never keeps
 * anything moving. A scroll ends it early, since the page's own tiles scroll and these do not.
 */
@Component({
  selector: 'app-weather-air',
  template: `
    @if (theme.moving(); as air) {
      <div class="air" aria-hidden="true">
        <div class="tiles" (animationend)="theme.settle()" (animationcancel)="theme.settle()"
             [style.--dx.px]="air.dx" [style.--dy.px]="air.dy" [style.animation-duration.s]="air.seconds"
             [style.inset]="inset(air.dx, air.dy)" [style.background-position]="startAt()"
             [style.background-image]="air.css.texture" [style.background-size]="air.css.size"></div>
      </div>
    }
  `,
  styles: `
    .air { position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; }
    .tiles { position: absolute; will-change: transform; animation: moveIn 4s cubic-bezier(0.12, 0.6, 0.2, 1) both; }
    @keyframes moveIn {
      from { transform: translate3d(var(--dx), var(--dy), 0); opacity: 0; }
      25% { opacity: 1; }
      to { transform: none; opacity: 1; }
    }
  `,
  host: { '(window:scroll)': 'theme.moving() && theme.settle()' },
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WeatherAirComponent {
  protected readonly theme = inject(ThemeService);

  /** Wider and taller than the screen by the way they have to come. */
  protected inset(dx: number, dy: number): string {
    const x = -Math.abs(dx);
    return `0 ${x}px ${dy}px ${x}px`;
  }

  /** The page's tiles start at the top of the document, so a page already scrolled lines up here too. */
  protected startAt(): string {
    return `0 ${-Math.round(window.scrollY)}px`;
  }
}
