import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { httpResource } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { BusService } from '../services/bus.service';
import { BustimeResponse, Prd, Error } from '../busResponse';
import { FavoritesService } from '../services/favorites.service';
import { ClockService } from '../services/clock.service';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { busArrivalTimes } from '../services/arrival-time';
import { formatDistance } from '../services/distance';
import { Favorite } from '../services/Favorite';
import { TimeuntilPipe } from '../timeuntil.pipe';
import { StopViewTrackerService } from '../services/prediction/stop-view-tracker.service';
import { AlertsService } from '../services/alerts.service';
import { CtaAlertsResponse, ServiceAlert, normalizeAlerts, sortBySeverity } from '../services/alerts/alert-model';
import { AlertsBannerComponent } from '../alerts-banner/alerts-banner.component';
import { ArtService } from '../services/art.service';
import { artTint, artWash } from '../services/art/art-tint';
import { soonestArrival } from '../services/art/art-moment';
import { ArtPlateComponent } from '../art-plate/art-plate.component';

interface BusArrivalDisplay extends Prd {
  apiArrivalTime: string;
  distance: string;
}

@Component({
  selector: 'app-arrivals',
  templateUrl: './arrivals.component.html',
  styleUrls: ['../arrivals-gallery.css', './arrivals.component.css'],
  // null leaves the stylesheet's fallback colour in place.
  host: { '[style.--line]': 'lineColor()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TimeuntilPipe, RouterLink, AlertsBannerComponent, ArtPlateComponent]
})
export class ArrivalsComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly busService = inject(BusService);
  private readonly favoritesService = inject(FavoritesService);
  private readonly clock = inject(ClockService);
  protected readonly prefs = inject(DisplayPreferencesService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tracker = inject(StopViewTrackerService);
  private readonly alertsService = inject(AlertsService);
  private readonly artService = inject(ArtService);

  readonly skeletonCards = [0, 1, 2];
  private readonly refreshInterval = 30 * 1000;

  private readonly routeParams = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  forRoute = computed(() => this.routeParams().get('route') ?? '');
  forDirection = computed(() => this.routeParams().get('direction') ?? '');
  forStopId = computed(() => +(this.routeParams().get('stopId') ?? 0));
  forStopName = computed(() => this.routeParams().get('stopName') ?? '');
  /** The label's second line: "Route 66, Eastbound". */
  stopLine = computed(() => [this.forRoute() && `Route ${this.forRoute()}`, this.forDirection()].filter(Boolean).join(', '));

  /** Today's piece for this stop. A bus has no line colour, so the screen takes its colour from the piece. */
  art = computed(() => {
    const stopId = this.forStopId();
    return stopId ? this.artService.pick({ kind: 'bus', stopId: String(stopId) }) : null;
  });
  artWash = computed(() => artWash(this.art()?.work));
  lineColor = computed(() => artTint(this.art()?.work));

  private readonly arrivalsResource = httpResource<BustimeResponse>(() => {
    const stopId = this.forStopId();
    return stopId ? this.busService.arrivalsUrl(stopId) : undefined;
  });

  private readonly alertsResource = httpResource<CtaAlertsResponse>(() => {
    const route = this.forRoute();
    return route ? this.alertsService.routeAlertsUrl(route) : undefined;
  });

  // Alerts are a side channel: a failed or malformed fetch shows no banner and never touches arrivals.
  alerts = computed<ServiceAlert[]>(() => {
    if (!this.alertsResource.hasValue()) {
      return [];
    }
    try {
      return sortBySeverity(normalizeAlerts(this.alertsResource.value()));
    } catch {
      return [];
    }
  });

  vehicles = computed<BusArrivalDisplay[] | null>(() => {
    const response = this.arrivalsResource.hasValue() ? this.arrivalsResource.value() : undefined;
    if (!response || response.error || !response.prd) {
      return null;
    }
    const receivedAt = this.lastRefreshed()?.getTime() ?? Date.now();
    const now = this.clock.now();
    return response.prd
      .filter(p => p.vid)
      .map(p => ({
        ...p,
        ...busArrivalTimes(p, receivedAt, now),
        // dstp is linear feet remaining along the route pattern, straight from the API.
        distance: formatDistance(p.dstp)
      }));
  });

  /** The soonest bus; the art plate is scaled to this wait. */
  nextArrival = computed(() => soonestArrival((this.vehicles() ?? []).map(vehicle =>
    ({ countdown: vehicle.prdctdn, destination: vehicle.des }))));

  error = computed<Error[] | null>(() => {
    if (this.arrivalsResource.error()) {
      return [{ stpid: '', msg: 'Network error' }];
    }
    const response = this.arrivalsResource.hasValue() ? this.arrivalsResource.value() : undefined;
    return response?.error ?? null;
  });

  isInitialLoading = computed(() => this.arrivalsResource.status() === 'loading');
  refreshing = computed(() => this.arrivalsResource.isLoading());
  canRefresh = computed(() => this.forStopId() > 0);
  lastRefreshed = signal<Date | null>(null);

  isFavorite = signal(true);
  favorited = signal(false);
  favoriteStop = computed<Favorite>(() => ({
    route: this.forRoute(),
    stopId: this.forStopId(),
    stopName: this.forStopName(),
    direction: this.forDirection()
  }));

  constructor() {
    // Refresh timestamp + haptic feedback on each successful load/reload.
    effect(() => {
      if (this.arrivalsResource.status() === 'resolved') {
        this.lastRefreshed.set(new Date());
        if (typeof navigator.vibrate !== 'undefined') {
          navigator.vibrate(5);
        }
      }
    });

    // Keep the favorite flag in sync with the current stop.
    effect(() => {
      const stop = this.favoriteStop();
      this.favoritesService.search(stop)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((index: number) => this.isFavorite.set(index >= 0));
    });

    const intervalId = setInterval(() => this.reload(), this.refreshInterval);
    this.destroyRef.onDestroy(() => clearInterval(intervalId));
  }

  getArrivals(): void {
    // A manual refresh says the rider is actually waiting at this stop, which dwell time alone
    // doesn't distinguish from a screen left open in a pocket.
    this.tracker.noteRefresh();
    this.reload();
  }

  private reload(): void {
    this.arrivalsResource.reload();
    this.alertsResource.reload();
  }

  addToFavorite(): void {
    this.favoritesService.addToFavorites(this.favoriteStop())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((wasAdded: boolean) => {
        this.favorited.set(wasAdded);
        setTimeout(() => {
          this.isFavorite.set(wasAdded);
        }, 300);
      });
  }
}
