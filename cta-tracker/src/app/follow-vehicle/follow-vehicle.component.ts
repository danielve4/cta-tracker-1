import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, DestroyRef } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { httpResource } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BusService } from '../services/bus.service';
import { ClockService } from '../services/clock.service';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { busArrivalTimes, formatClockTime, parseBusTime } from '../services/arrival-time';
import { BusChange, busChange, isHiddenPrediction } from '../services/bus-change';
import { formatDistance } from '../services/distance';
import { busStopCommands } from '../services/follow-stop-link';
import {
  FALLBACK_STOP_LIMIT, busAtStops, fallbackWindow, lastHeard, nextWindowStart, patternStops
} from '../services/bus-follow-fallback';
import { BustimeResponse, Prd } from '../busResponse';
import { TimeuntilPipe } from '../timeuntil.pipe';

interface BusPredictionDisplay extends Prd {
  apiArrivalTime: string;
  distance: string;
  /** What CTA changed at this stop (canceled, drop-off only, short trip...), or null. */
  change: BusChange | null;
}

@Component({
  selector: 'app-follow-vehicle',
  templateUrl: './follow-vehicle.component.html',
  styleUrls: ['./follow-vehicle.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TimeuntilPipe, RouterLink]
})
export class FollowVehicleComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly busService = inject(BusService);
  private readonly clock = inject(ClockService);
  protected readonly prefs = inject(DisplayPreferencesService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly refreshInterval = 30 * 1000;
  readonly placeholderRows = [0, 1, 2, 3];

  private readonly routeParams = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  private readonly queryParams = toSignal(this.activatedRoute.queryParamMap,
    { initialValue: this.activatedRoute.snapshot.queryParamMap });
  vehicleId = computed(() => +(this.routeParams().get('vehicleId') ?? 0));
  fromStopId = computed(() => this.queryParams().get('from') ?? '');

  // What the link from the arrivals screen says about the bus, for the header and the fallback.
  private readonly linkRoute = computed(() => this.queryParams().get('rt') ?? '');
  private readonly linkDirection = computed(() => this.queryParams().get('dir') ?? '');
  private readonly linkDestination = computed(() => this.queryParams().get('des') ?? '');

  private readonly followResource = httpResource<BustimeResponse>(() => {
    const id = this.vehicleId();
    return id ? this.busService.followUrl(id) : undefined;
  });

  private readonly response = computed(() =>
    this.followResource.hasValue() ? this.followResource.value() : undefined);

  private readonly followed = computed(() => this.response()?.prd ?? []);

  /** CTA answered, but not with this bus: "No data found for parameter", or nothing listed. */
  private readonly followMissing = computed(() => {
    const response = this.response();
    return !!response && (!!response.error || !this.followed().length);
  });

  // ── Fallback: this bus among the arrivals at up to ten stops along its route ──

  /** The last time following by id worked on this screen: the bus's route and its next stop. */
  private readonly lastKnown = signal<Prd | null>(null);
  /** The first stop the bus still had a prediction for; the fallback's window starts there. */
  private readonly busNextStop = signal<string | undefined>(undefined);

  private readonly route = computed(() => this.linkRoute() || this.lastKnown()?.rt || '');
  private readonly routeDirection = computed(() => this.linkDirection() || this.lastKnown()?.rtdir || '');
  /** The stop the window is built around: the rider's stop, else where the bus was last seen. */
  private readonly anchorStop = computed(() => this.fromStopId() || (this.lastKnown()?.stpid ?? ''));

  // Saved on the phone and refreshed once a day, like the stop lists; asked for only when needed.
  private readonly patternsResource = rxResource({
    params: () => {
      const route = this.route();
      return this.followMissing() && route && this.routeDirection() && this.anchorStop() ? { route } : undefined;
    },
    stream: ({ params }) => this.busService.patterns(params.route)
  });

  private readonly routeStops = computed(() => patternStops(
    this.patternsResource.hasValue() ? this.patternsResource.value() : null,
    this.routeDirection(), this.anchorStop()));

  private readonly window = computed(() =>
    fallbackWindow(this.routeStops(), this.anchorStop(), this.busNextStop()));

  private readonly fallbackResource = httpResource<BustimeResponse>(() => {
    const window = this.window();
    return this.followMissing() && window.length ? this.busService.stopsArrivalsUrl(window) : undefined;
  });

  private readonly fallbackFound = computed(() => {
    if (!this.followMissing() || !this.fallbackResource.hasValue()) {
      return [];
    }
    return busAtStops(this.fallbackResource.value().prd, String(this.vehicleId()), this.window());
  });

  /** Whether the list comes from the stops' arrivals instead of from following the bus. */
  usingFallback = computed(() => this.fallbackFound().length > 0);
  readonly fallbackStopLimit = FALLBACK_STOP_LIMIT;
  lastHeardAt = computed(() => {
    const heard = lastHeard(this.fallbackFound());
    return heard ? formatClockTime(parseBusTime(heard)) : '';
  });

  predictions = computed<BusPredictionDisplay[] | null>(() => {
    const source = this.followMissing() ? this.fallbackFound() : this.followed();
    if (!source.length) {
      return null;
    }
    const receivedAt = this.lastRefreshed()?.getTime() ?? Date.now();
    const now = this.clock.now();
    // Stops stay in route order; only CTA's invalidated predictions are dropped.
    return source.filter(p => !isHiddenPrediction(p)).map(p => ({
      ...p,
      ...busArrivalTimes(p, receivedAt, now),
      // dstp is linear feet remaining along the route pattern, straight from the API.
      distance: formatDistance(p.dstp),
      change: busChange(p)
    }));
  });

  routeNumber = computed(() => this.predictions()?.[0]?.rt || this.route());
  direction = computed(() => this.predictions()?.[0]?.rtdir || this.routeDirection());
  destination = computed(() => this.predictions()?.[0]?.des || this.linkDestination() || this.lastKnown()?.des || '');

  /** Still working out the fallback: waiting on the route's stops or on their arrivals. */
  lookingElsewhere = computed(() => this.followMissing() && !this.usingFallback()
    && (this.patternsResource.isLoading() || this.fallbackResource.isLoading()));

  /** What to say when there is nothing to list, in place of CTA's own error text. */
  message = computed<string | null>(() => {
    if (this.followResource.error() && !this.predictions()) {
      return 'Could not reach CTA. Trying again every 30 seconds.';
    }
    if (!this.followMissing() || this.usingFallback() || this.lookingElsewhere()) {
      return null;
    }
    const bus = `bus #${this.vehicleId()}`;
    return this.window().length
      ? `CTA is not sharing where ${bus} is right now, and it is not listed at the ${this.window().length} stops checked along its route.`
      : `CTA is not sharing where ${bus} is right now.`;
  });

  refreshing = computed(() => this.followResource.isLoading() || this.fallbackResource.isLoading());
  canRefresh = computed(() => this.vehicleId() > 0);
  lastRefreshed = signal<Date | null>(null);

  constructor() {
    effect(() => {
      const follow = this.followResource.status();
      const fallback = this.fallbackResource.status();
      if (follow === 'resolved' || fallback === 'resolved') {
        this.lastRefreshed.set(new Date());
        if (typeof navigator.vibrate !== 'undefined') {
          navigator.vibrate(5);
        }
      }
    });
    // Remember where the bus was whenever following it works, so a later miss has somewhere to start.
    effect(() => {
      const next = this.followed()[0];
      if (next && !this.followMissing()) {
        this.lastKnown.set(next);
        this.busNextStop.set(String(next.stpid));
      }
    });

    const intervalId = setInterval(() => this.getFollowData(), this.refreshInterval);
    this.destroyRef.onDestroy(() => clearInterval(intervalId));
  }

  /** Where tapping a stop row goes: that stop's arrivals, for the route and direction of this bus. */
  protected stopCommands(prediction: Prd): string[] | null {
    return busStopCommands(prediction);
  }

  /**
   * Asks again: following by id first, and the fallback's stops too while it is in use. The
   * fallback's window moves up to the first stop the bus still has, so it moves along with the bus;
   * when that changes the stops, the new request is the refresh.
   */
  getFollowData(): void {
    this.followResource.reload();
    if (!this.followMissing()) {
      return;
    }
    const before = this.window().join(',');
    this.busNextStop.set(nextWindowStart(this.fallbackFound(), this.busNextStop()));
    if (this.window().join(',') === before) {
      this.fallbackResource.reload();
    }
  }
}
