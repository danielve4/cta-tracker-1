import { Component, ChangeDetectionStrategy, DestroyRef, ElementRef, signal, computed, inject, afterNextRender, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BusService } from '../services/bus.service';
import { TrainService } from '../services/train.service';
import { BustimeResponse, Route, Error } from '../busResponse';
import { CTALine } from '../trainResponse';
import { SuggestedStopComponent } from '../suggested-stop/suggested-stop.component';
import { HolidayTrainCardComponent } from '../holiday-train/holiday-train-card.component';
import { FollowNumberComponent } from '../follow-number/follow-number.component';

@Component({
  selector: 'app-routes',
  templateUrl: './routes.component.html',
  styleUrls: ['./routes.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, SuggestedStopComponent, HolidayTrainCardComponent, FollowNumberComponent]
})
export class RoutesComponent {
  private readonly busService = inject(BusService);
  private readonly trainService = inject(TrainService);

  private readonly destroyRef = inject(DestroyRef);
  private readonly searchForm = viewChild.required<ElementRef<HTMLElement>>('searchForm');

  readonly placeholderRows = [0, 1, 2, 3, 4, 5];
  private readonly searchFocused = signal(false);
  private readonly query = signal('');
  /**
   * While the rider is searching, the results list keeps a screen's height. Without it, typing
   * down to one result shrinks the page under the current scroll position, the browser clamps the
   * scroll, and the search box and its result jump (on iOS, often to under the keyboard).
   */
  readonly holdSpace = computed(() => this.searchFocused() || this.query() !== '');
  private viewportCleanup: (() => void) | null = null;
  routes = signal<Route[] | null>(null);
  private allRoutes: Route[] = [];
  error = signal<Error[] | null>(null);
  trainLines = signal<CTALine[] | null>(null);

  constructor() {
    // Load after the first (hydration) render so the synchronous cached `of(...)` paths
    // in the services can't populate signals before hydration — keeps the server skeleton
    // and the client's first render identical.
    afterNextRender(() => {
      this.trainService.getComprehensiveData().subscribe(data => {
        if (data.lines) {
          this.trainLines.set(data.lines);
        }
      });

      this.busService.routes().subscribe((response: BustimeResponse) => {
        if (response.error) {
          this.error.set(response.error);
        } else if (response.routes) {
          this.routes.set(response.routes);
          this.allRoutes = response.routes;
        }
      });
    });
  }

  /**
   * Focusing the search box scrolls it to the top of the screen, so every result renders below it
   * and above the keyboard. Done again when the keyboard finishes opening (the visual viewport
   * shrinks), since iOS scrolls the page its own way while it animates.
   */
  onSearchFocus(): void {
    this.searchFocused.set(true);
    this.pinSearch();
    const viewport = window.visualViewport;
    if (viewport && !this.viewportCleanup) {
      const onResize = () => this.pinSearch();
      viewport.addEventListener('resize', onResize);
      this.viewportCleanup = () => viewport.removeEventListener('resize', onResize);
      this.destroyRef.onDestroy(() => this.viewportCleanup?.());
    }
  }

  onSearchBlur(): void {
    this.searchFocused.set(false);
    this.viewportCleanup?.();
    this.viewportCleanup = null;
  }

  /** After a frame, so the list's held space is laid out before scrolling into it. */
  private pinSearch(): void {
    requestAnimationFrame(() => {
      const form = this.searchForm().nativeElement;
      const top = form.getBoundingClientRect().top;
      const margin = parseFloat(getComputedStyle(form).scrollMarginTop) || 0;
      if (Math.abs(top - margin) > 2) {
        form.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
  }

  search(criteria: string): void {
    this.query.set(criteria.trim());
    criteria = (criteria ? criteria.trim() : '').toLowerCase();
    this.routes.set(this.allRoutes.filter(route =>
      route.rtnm.toLowerCase().includes(criteria) || route.rt.includes(criteria)
    ));
  }
}
