import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, untracked } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
import { LiveFeedService } from '../services/live-feed/live-feed.service';
import { TimeuntilPipe } from '../timeuntil.pipe';
import { FollowDestination, FollowDestinationComponent } from '../follow-destination/follow-destination.component';
import { DestinationOption } from '../services/destination-search';
import { StopAhead, destinationState, notFoundWords, stopsAhead } from '../services/follow-number';

interface BusPredictionDisplay extends Prd {
  apiArrivalTime: string;
  distance: string;
  arrivalEpochMs: number;
  /** What CTA changed at this stop (canceled, drop-off only, short trip...), or null. */
  change: BusChange | null;
}

@Component({
  selector: 'app-follow-vehicle',
  templateUrl: './follow-vehicle.component.html',
  styleUrls: ['./follow-vehicle.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TimeuntilPipe, RouterLink, FollowDestinationComponent]
})
export class FollowVehicleComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly busService = inject(BusService);
  private readonly clock = inject(ClockService);
  protected readonly prefs = inject(DisplayPreferencesService);
  private readonly feed = inject(LiveFeedService);

  readonly placeholderRows = [0, 1, 2, 3];

  private readonly routeParams = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  private readonly queryParams = toSignal(this.activatedRoute.queryParamMap,
    { initialValue: this.activatedRoute.snapshot.queryParamMap });
  vehicleId = computed(() => +(this.routeParams().get('vehicleId') ?? 0));
  fromStopId = computed(() => this.queryParams().get('from') ?? '');
  /** The stop picked as the destination, kept in the address so a reload keeps it. */
  destinationId = computed(() => this.queryParams().get('to') ?? '');

  // What the link from the arrivals screen says about the bus, for the header and the fallback.
  private readonly linkRoute = computed(() => this.queryParams().get('rt') ?? '');
  private readonly linkDirection = computed(() => this.queryParams().get('dir') ?? '');
  private readonly linkDestination = computed(() => this.queryParams().get('des') ?? '');

  // Every 30 s through the live feed, shared with a trip riding this bus and its pill.
  private readonly followResource = this.feed.watch<BustimeResponse>(() => {
    const id = this.vehicleId();
    return id ? this.busService.followUrl(id) : undefined;
  });

  private readonly response = computed(() => this.followResource.value());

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

  // Saved on the phone and refreshed once a day, like the stop lists. Asked for once the route is
  // known: the fallback needs it, and so does the destination list, for stops past what CTA times.
  private readonly patternsResource = rxResource({
    params: () => {
      const route = this.route();
      return route && this.routeDirection() ? { route } : undefined;
    },
    stream: ({ params }) => this.busService.patterns(params.route)
  });

  private readonly routeStops = computed(() => patternStops(
    this.patternsResource.hasValue() ? this.patternsResource.value() : null,
    this.routeDirection(), this.anchorStop()));

  private readonly window = computed(() =>
    fallbackWindow(this.routeStops(), this.anchorStop(), this.busNextStop()));

  // Asked once per window, and again on each follow answer that still misses (see the constructor),
  // so it keeps step with following by id rather than running a clock of its own.
  private readonly fallbackResource = this.feed.watch<BustimeResponse>(() => {
    const window = this.window();
    return this.followMissing() && window.length ? this.busService.stopsArrivalsUrl(window) : undefined;
  }, { everyMs: Infinity });

  private readonly fallbackFound = computed(() => {
    if (!this.followMissing() || !this.fallbackResource.hasValue()) {
      return [];
    }
    return busAtStops(this.fallbackResource.value()!.prd, String(this.vehicleId()), this.window());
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
    const answeredAt = this.followMissing() ? this.fallbackResource.receivedAt() : this.followResource.receivedAt();
    const receivedAt = Number.isFinite(answeredAt) ? answeredAt : Date.now();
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

  // ── Destination: a stop on the way, from the bus's next stop to the end of its route ──

  /** The route's stops in order (the whole pattern that serves the bus's next stop). */
  private readonly routeOrder = computed<StopAhead[]>(() => {
    const next = this.predictions()?.[0]?.stpid ?? this.busNextStop();
    if (!next) {
      return [];
    }
    const stops = patternStops(this.patternsResource.hasValue() ? this.patternsResource.value() : null,
      this.direction(), String(next));
    return stops.map(stop => ({ id: stop.stpid, name: stop.stpnm }));
  });

  private readonly listedStops = computed<StopAhead[]>(() =>
    (this.predictions() ?? []).map(p => ({ id: String(p.stpid), name: p.stpnm })));

  destinationOptions = computed<DestinationOption[]>(() => {
    const predictions = this.predictions() ?? [];
    return stopsAhead(this.listedStops(), this.routeOrder()).map(stop => {
      const row = predictions.find(p => String(p.stpid) === stop.id);
      return { ...stop, detail: this.clockAt(row) };
    });
  });

  /** The last name seen for the destination, so it can still be named once the bus is past it. */
  private readonly destinationName = signal('');

  destination = computed<FollowDestination | null>(() => {
    const id = this.destinationId();
    if (!id) {
      return null;
    }
    const predictions = this.predictions() ?? [];
    // The fallback lists only up to ten stops, so its list is no guide to what the bus has passed
    // either; the route's order decides both ways.
    const state = destinationState(id, this.listedStops().map(stop => stop.id),
      this.routeOrder().map(stop => stop.id), false);
    const row = state.kind === 'timed' ? predictions[state.index] : undefined;
    const name = row?.stpnm || this.routeOrder().find(stop => stop.id === id)?.name || this.destinationName() || 'your stop';
    return {
      name, state,
      countdown: row?.prdctdn,
      clock: this.clockAt(row)
    };
  });

  /** A row's arrival as a clock time. CTA's "DUE" has no minute count, so it is the latest answer's time. */
  private clockAt(row: BusPredictionDisplay | undefined): string | undefined {
    if (!row) {
      return undefined;
    }
    if (!isNaN(row.arrivalEpochMs)) {
      return formatClockTime(row.arrivalEpochMs);
    }
    return row.prdctdn === 'DUE' ? formatClockTime(this.lastRefreshed()?.getTime() ?? Date.now()) : undefined;
  }

  /** Keeps the pick in the address (replacing this entry, so Back still leaves the screen). */
  pickDestination(id: string | null): void {
    this.destinationName.set(this.destinationOptions().find(option => option.id === id)?.name ?? '');
    this.router.navigate([], {
      relativeTo: this.activatedRoute,
      queryParams: { to: id || null },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  routeNumber = computed(() => this.predictions()?.[0]?.rt || this.route());
  direction = computed(() => this.predictions()?.[0]?.rtdir || this.routeDirection());
  /** Where the bus is running to, its headsign. */
  routeDestination = computed(() => this.predictions()?.[0]?.des || this.linkDestination() || this.lastKnown()?.des || '');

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
    if (!this.route()) {
      // Typed in, never seen: most likely the number is not one in service.
      return notFoundWords('bus', String(this.vehicleId()));
    }
    return this.window().length
      ? `CTA is not sharing where ${bus} is right now, and it is not listed at the ${this.window().length} stops checked along its route.`
      : `CTA is not sharing where ${bus} is right now.`;
  });

  refreshing = computed(() => this.followResource.isLoading() || this.fallbackResource.isLoading());
  canRefresh = computed(() => this.vehicleId() > 0);
  lastRefreshed = signal<Date | null>(null);

  constructor() {
    // Refresh timestamp + haptic feedback on each new answer, timed from when it landed.
    effect(() => {
      const at = Math.max(...[this.followResource.receivedAt(), this.fallbackResource.receivedAt()]
        .filter(Number.isFinite));
      if (Number.isFinite(at) && at !== untracked(this.lastRefreshed)?.getTime()) {
        this.lastRefreshed.set(new Date(at));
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

    // Each answer from following by id that still misses the bus moves the fallback's window up to
    // the first stop the bus still has, so it moves along with the bus. A new window is a new
    // request; the same window is asked again. The fallback's first answer is never asked twice.
    effect(() => {
      this.followResource.receivedAt();
      untracked(() => {
        const fallback = this.fallbackResource.status();
        if (!this.followMissing() || (fallback !== 'resolved' && fallback !== 'error')) {
          return;
        }
        const before = this.window().join(',');
        this.busNextStop.set(nextWindowStart(this.fallbackFound(), this.busNextStop()));
        if (this.window().join(',') === before) {
          this.fallbackResource.reload();
        }
      });
    });
  }

  /** Where tapping a stop row goes: that stop's arrivals, for the route and direction of this bus. */
  protected stopCommands(prediction: Prd): string[] | null {
    return busStopCommands(prediction);
  }

  /**
   * Asks again now: following by id, and while it misses the bus, its next answer moves the
   * fallback along (see the constructor).
   */
  getFollowData(): void {
    this.followResource.reload();
  }
}
