import { Component, ChangeDetectionStrategy, computed, effect, inject, signal, DestroyRef } from '@angular/core';
import { httpResource } from '@angular/common/http';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TrainService } from '../services/train.service';
import { ClockService } from '../services/clock.service';
import { GtfsRealtimeService, needsGtfsKey } from '../services/gtfs-realtime.service';
import {
  Crowding, GtfsFeed, GtfsTripUpdate, GtfsVehicle, LineTrain, TrainPositionsResponse, byDirection, canceledTrips,
  crowdingByVehicle, crowdingFor, crowdingSummary, trainsOnLine, tripsSkippingStops
} from '../services/line-status';
import { TRAIN_DIRECTION_MAP, TRAIN_LINE_CSS_MAP, TRAIN_ROUTE_ID_TO_LINE_NAME } from '../trainResponse';

type Mode = 'train' | 'bus';
/** What the GTFS Realtime half of the page can show: data, a missing key, or nothing. */
type FeedState = 'loading' | 'ready' | 'needs-key' | 'unavailable';

const BUS_ROUTE_PATTERN = /^[A-Za-z0-9]{1,6}$/;

/**
 * Line Status, reached from Settings once its switch is on. One train line or bus route at a time:
 * the trains running now (Train Tracker), how full they are and which trips CTA canceled (GTFS
 * Realtime, beta). The GTFS half fails on its own: without a key the trains are still listed.
 */
@Component({
  selector: 'app-line-status',
  templateUrl: './line-status.component.html',
  styleUrls: ['./line-status.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink]
})
export class LineStatusComponent {
  private readonly trainService = inject(TrainService);
  private readonly gtfs = inject(GtfsRealtimeService);
  private readonly clock = inject(ClockService);

  readonly modes: { id: Mode; label: string }[] = [
    { id: 'train', label: 'Trains' },
    { id: 'bus', label: 'Buses' }
  ];
  readonly lines = Object.entries(TRAIN_ROUTE_ID_TO_LINE_NAME).map(([id, name]) => ({
    id, name: name.replace(/ Line$/, ''), color: `var(${TRAIN_LINE_CSS_MAP[id]})`
  }));

  readonly mode = signal<Mode>('train');
  readonly line = signal('Red');
  readonly busRoute = signal('');
  readonly lastRefreshed = signal<Date | null>(null);
  private readonly refreshInterval = 30 * 1000;

  /** The GTFS route id on screen: a train line id, or a bus route once one is entered. */
  readonly route = computed(() => this.mode() === 'train' ? this.line() : this.busRoute());
  readonly lineName = computed(() => TRAIN_ROUTE_ID_TO_LINE_NAME[this.line()] ?? this.line());
  readonly lineColor = computed(() => `var(${TRAIN_LINE_CSS_MAP[this.line()]})`);

  private readonly positionsResource = httpResource<TrainPositionsResponse>(() =>
    this.mode() === 'train' ? this.trainService.positionsUrl(this.line()) : undefined);
  private readonly vehiclesResource = httpResource<GtfsFeed<GtfsVehicle>>(() =>
    this.route() ? this.gtfs.feedUrl('vehicles', this.route()) : undefined);
  private readonly tripsResource = httpResource<GtfsFeed<GtfsTripUpdate>>(() =>
    this.route() ? this.gtfs.feedUrl('trips', this.route()) : undefined);

  private readonly vehicles = computed(() => this.vehiclesResource.hasValue() ? this.vehiclesResource.value() : undefined);
  private readonly trips = computed(() => this.tripsResource.hasValue() ? this.tripsResource.value() : undefined);
  private readonly crowding = computed(() => crowdingByVehicle(this.vehicles()));

  readonly feedState = computed<FeedState>(() => {
    const errors = [this.vehiclesResource.error(), this.tripsResource.error()];
    if (errors.some(needsGtfsKey)) {
      return 'needs-key';
    }
    if (this.vehicles() || this.trips()) {
      return 'ready';
    }
    if (errors.some(Boolean)) {
      return 'unavailable';
    }
    return 'loading';
  });

  readonly trains = computed<LineTrain[] | null>(() => {
    if (!this.positionsResource.hasValue()) {
      return null;
    }
    return trainsOnLine(this.positionsResource.value(), this.crowding());
  });
  readonly trainError = computed(() => {
    if (this.positionsResource.error()) {
      return 'Could not reach Train Tracker.';
    }
    const ctatt = this.positionsResource.hasValue() ? this.positionsResource.value()?.ctatt : undefined;
    return ctatt && ctatt.errCd !== '0' && ctatt.errNm ? ctatt.errNm : null;
  });
  readonly directions = computed(() => byDirection(this.trains() ?? []).map(group => ({
    ...group,
    label: TRAIN_DIRECTION_MAP[this.line()]?.[group.direction] ?? `Direction ${group.direction}`
  })));

  /** For buses, the count comes from the GTFS vehicles, since Train Tracker has none. */
  readonly busCount = computed(() => this.vehicles()?.entities.length ?? null);
  readonly crowdingCounts = computed(() => crowdingSummary(
    (this.vehicles()?.entities ?? []).map(v => crowdingFor(v.occupancyStatus)).filter((c): c is Crowding => c !== null)));
  readonly canceled = computed(() => canceledTrips(this.trips(), new Date(this.clock.now())));
  readonly skipping = computed(() => tripsSkippingStops(this.trips()));

  readonly isInitialLoading = computed(() => this.mode() === 'train'
    ? this.positionsResource.status() === 'loading'
    : this.vehiclesResource.status() === 'loading');
  readonly refreshing = computed(() =>
    this.positionsResource.isLoading() || this.vehiclesResource.isLoading() || this.tripsResource.isLoading());

  constructor() {
    effect(() => {
      const settled = [this.positionsResource.status(), this.vehiclesResource.status()];
      if (settled.includes('resolved')) {
        this.lastRefreshed.set(new Date());
      }
    });
    const intervalId = setInterval(() => this.refresh(), this.refreshInterval);
    inject(DestroyRef).onDestroy(() => clearInterval(intervalId));
  }

  setBusRoute(value: string): void {
    const route = value.trim().replace(/^#/, '');
    this.busRoute.set(BUS_ROUTE_PATTERN.test(route) ? route.toUpperCase() : '');
  }

  refresh(): void {
    this.positionsResource.reload();
    this.vehiclesResource.reload();
    this.tripsResource.reload();
  }
}
