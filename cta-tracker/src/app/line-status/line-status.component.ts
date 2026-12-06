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

/** What the GTFS Realtime half of the page can show: data, a missing key, or nothing. */
type FeedState = 'loading' | 'ready' | 'needs-key' | 'unavailable';

/**
 * Line Status, reached from Settings once its switch is on. One train line at a time: the trains
 * running now (Train Tracker, every 30 seconds), and how full they are and which trips CTA canceled
 * (GTFS Realtime, beta, every 3 minutes, since each pull decodes CTA's citywide feed). The GTFS half
 * fails on its own: without a key the trains are still listed. Buses aren't here: bus arrivals
 * already mark canceled trips, and CTA sends no bus crowding.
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

  readonly lines = Object.entries(TRAIN_ROUTE_ID_TO_LINE_NAME).map(([id, name]) => ({
    id, name: name.replace(/ Line$/, ''), color: `var(${TRAIN_LINE_CSS_MAP[id]})`
  }));

  readonly line = signal('Red');
  readonly lastRefreshed = signal<Date | null>(null);
  private readonly refreshInterval = 30 * 1000;
  /** The GTFS feeds change slowly next to train positions, and each pull decodes the whole city. */
  private readonly feedRefreshInterval = 3 * 60 * 1000;

  readonly lineName = computed(() => TRAIN_ROUTE_ID_TO_LINE_NAME[this.line()] ?? this.line());
  readonly lineColor = computed(() => `var(${TRAIN_LINE_CSS_MAP[this.line()]})`);

  private readonly positionsResource = httpResource<TrainPositionsResponse>(() =>
    this.trainService.positionsUrl(this.line()));
  private readonly vehiclesResource = httpResource<GtfsFeed<GtfsVehicle>>(() =>
    this.gtfs.feedUrl('vehicles', this.line()));
  private readonly tripsResource = httpResource<GtfsFeed<GtfsTripUpdate>>(() =>
    this.gtfs.feedUrl('trips', this.line()));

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

  readonly crowdingCounts = computed(() => crowdingSummary(
    (this.vehicles()?.entities ?? []).map(v => crowdingFor(v.occupancyStatus)).filter((c): c is Crowding => c !== null)));
  readonly canceled = computed(() => canceledTrips(this.trips(), new Date(this.clock.now())));
  readonly skipping = computed(() => tripsSkippingStops(this.trips()));

  readonly isInitialLoading = computed(() => this.positionsResource.status() === 'loading');
  readonly refreshing = computed(() =>
    this.positionsResource.isLoading() || this.vehiclesResource.isLoading() || this.tripsResource.isLoading());

  constructor() {
    effect(() => {
      if (this.positionsResource.status() === 'resolved') {
        this.lastRefreshed.set(new Date());
      }
    });
    const positionsId = setInterval(() => this.positionsResource.reload(), this.refreshInterval);
    const feedsId = setInterval(() => this.reloadFeeds(), this.feedRefreshInterval);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(positionsId);
      clearInterval(feedsId);
    });
  }

  /** The refresh button pulls everything, the GTFS feeds included. */
  refresh(): void {
    this.positionsResource.reload();
    this.reloadFeeds();
  }

  private reloadFeeds(): void {
    this.vehiclesResource.reload();
    this.tripsResource.reload();
  }
}
