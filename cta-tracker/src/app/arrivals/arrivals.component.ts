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
import { BusChange, busChange, forRiders, isCanceled } from '../services/bus-change';
import { formatDistance } from '../services/distance';
import { BusDetoursResponse, activeDetours, detourAlerts } from '../services/bus-detours';
import { Favorite } from '../services/Favorite';
import { TimeuntilPipe } from '../timeuntil.pipe';
import { StopViewTrackerService } from '../services/prediction/stop-view-tracker.service';
import { AlertsService } from '../services/alerts.service';
import { CtaAlertsResponse, ServiceAlert, normalizeAlerts, sortBySeverity } from '../services/alerts/alert-model';
import { AlertsBannerComponent } from '../alerts-banner/alerts-banner.component';
import { ArtService } from '../services/art.service';
import { artworkByline } from '../services/art/art-catalog';
import { busPaint } from '../services/art/art-paint';
import { ROW_MARK_ASPECT, galleryGround } from '../services/art/gallery-ground';
import { countdownMinutes, soonestArrival } from '../services/art/art-moment';
import { arrivalMark } from '../services/texture/brush-stroke';
import { ThemeService } from '../services/theme.service';
import { ArtPlateComponent } from '../art-plate/art-plate.component';

interface BusArrivalDisplay extends Prd {
  apiArrivalTime: string;
  distance: string;
  /** What CTA changed about this bus (canceled, express, short trip...), or null. */
  change: BusChange | null;
}

@Component({
  selector: 'app-arrivals',
  templateUrl: './arrivals.component.html',
  styleUrls: ['../arrivals-gallery.css', './arrivals.component.css'],
  // The room is bound here and drawn in arrivals-gallery.css: the wall's colour comes from the
  // stop's artwork, the plaster and linen are generated per stop, and the paint is the artwork's
  // colour too, since a bus has no line colour of its own.
  host: {
    '[style.--paint]': 'paint()',
    '[style.--wall]': 'ground().wall',
    '[style.--plaster]': 'ground().plaster',
    '[style.--linen]': 'ground().linen',
    '[style.--title-mark]': 'ground().titleMark'
  },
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
  private readonly theme = inject(ThemeService);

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
  /** "Water Lilies" and "Claude Monet, 1906", for the line under the picture. */
  artCredit = computed(() => {
    const work = this.art()?.work;
    return work ? { title: work.title, byline: artworkByline(work) } : null;
  });
  /** Long names are set smaller, so they do not run to five lines beside the picture. */
  longName = computed(() => this.forStopName().length > 20);

  ground = computed(() => galleryGround(`bus:${this.forStopId()}`, this.art()?.work, this.theme.resolvedTheme()));
  paint = computed(() => busPaint(this.art()?.work, this.theme.resolvedTheme()));

  private readonly arrivalsResource = httpResource<BustimeResponse>(() => {
    const stopId = this.forStopId();
    return stopId ? this.busService.arrivalsUrl(stopId) : undefined;
  });

  private readonly alertsResource = httpResource<CtaAlertsResponse>(() => {
    const route = this.forRoute();
    return route ? this.alertsService.routeAlertsUrl(route) : undefined;
  });

  private readonly detoursResource = httpResource<BusDetoursResponse>(() => {
    const route = this.forRoute();
    return route ? this.busService.detoursUrl(route, this.forDirection()) : undefined;
  });

  // Alerts are a side channel: a failed or malformed fetch shows no banner and never touches arrivals.
  private readonly routeAlerts = computed<ServiceAlert[]>(() => {
    if (!this.alertsResource.hasValue()) {
      return [];
    }
    try {
      return normalizeAlerts(this.alertsResource.value());
    } catch {
      return [];
    }
  });

  // Live detours from Bus Tracker join the route's alerts, unless an alert already describes them.
  // Like alerts, a failed fetch just shows none.
  private readonly detours = computed<ServiceAlert[]>(() => {
    if (!this.detoursResource.hasValue()) {
      return [];
    }
    try {
      const inForce = activeDetours(this.detoursResource.value(), this.forRoute(), this.forDirection(), new Date(this.clock.now()));
      return detourAlerts(inForce, this.forRoute(), this.routeAlerts());
    } catch {
      return [];
    }
  });

  alerts = computed<ServiceAlert[]>(() => sortBySeverity([...this.routeAlerts(), ...this.detours()]));

  vehicles = computed<BusArrivalDisplay[] | null>(() => {
    const response = this.arrivalsResource.hasValue() ? this.arrivalsResource.value() : undefined;
    if (!response || response.error || !response.prd) {
      return null;
    }
    const receivedAt = this.lastRefreshed()?.getTime() ?? Date.now();
    const now = this.clock.now();
    // CTA's invalidated trips are dropped and canceled buses listed after the ones still coming.
    return forRiders(response.prd.filter(p => p.vid))
      .map(p => ({
        ...p,
        ...busArrivalTimes(p, receivedAt, now),
        // dstp is linear feet remaining along the route pattern, straight from the API.
        distance: formatDistance(p.dstp),
        change: busChange(p)
      }));
  });

  /** The soonest bus that is still coming; the art plate is scaled to this wait. */
  nextArrival = computed(() => soonestArrival((this.vehicles() ?? [])
    .filter(vehicle => !isCanceled(vehicle))
    .map(vehicle => ({ countdown: vehicle.prdctdn, destination: vehicle.des }))));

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

  protected statusOf(vehicle: BusArrivalDisplay): 'canceled' | 'due' | 'delayed' | 'live' {
    if (vehicle.change?.kind === 'canceled') {
      return 'canceled';
    }
    return vehicle.prdctdn === 'DUE' ? 'due' : vehicle.change?.kind === 'delayed' ? 'delayed' : 'live';
  }

  /**
   * The mark under a bus's countdown. Seeded by the vehicle, so a bus keeps its own stroke all the
   * way in, and loaded by the wait, so the stroke fills as it gets closer.
   */
  protected markFor(vehicle: BusArrivalDisplay): string {
    return arrivalMark(`bus:${vehicle.vid}`, 'paint', countdownMinutes(vehicle.prdctdn), ROW_MARK_ASPECT);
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
    this.detoursResource.reload();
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
