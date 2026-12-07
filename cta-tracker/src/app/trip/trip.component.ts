import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, DestroyRef, afterNextRender } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { httpResource } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BusService } from '../services/bus.service';
import { TrainService } from '../services/train.service';
import { ClockService } from '../services/clock.service';
import { FavoritesService } from '../services/favorites.service';
import { formatClockTime } from '../services/arrival-time';
import { browserStorage } from '../services/prediction/safe-storage';
import {
  ActiveRide, LegOption, MAX_TRIP_LEGS, MAX_WALK_MINUTES, RideProgress, Trip, TripLeg,
  ownWalk, planFrom, readActiveRide, routeLabel, tripStory, tripWalks, withWalk
} from '../services/trip/trip';
import {
  busAlightFromArrivals, busLegOptions, busRideProgress, trainAlightFromArrivals, trainLegOptions, trainRideProgress
} from '../services/trip/trip-options';
import { BustimeResponse } from '../busResponse';
import { TRAIN_LINE_CSS_MAP, TrainApiResponse } from '../trainResponse';

/** The ride under way, kept on the phone so a reload (iOS discards a backgrounded app) keeps it. */
export const ACTIVE_RIDE_KEY = 'trip-active-ride';

/** One vehicle listed under a leg, worded for the row. */
interface OptionRow {
  option: LegOption;
  minutes: string;
  boardClock: string;
  alightClock: string;
  /** For the first leg: what the rest of the trip comes to if the rider takes this one. */
  then: string;
}

interface LegView {
  index: number;
  leg: TripLeg;
  label: string;
  color: string;
  state: 'riding' | 'done' | 'upcoming';
  rows: OptionRow[];
  loading: boolean;
  failed: boolean;
}

@Component({
  selector: 'app-trip',
  templateUrl: './trip.component.html',
  styleUrls: ['./trip.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink]
})
export class TripComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly busService = inject(BusService);
  private readonly trainService = inject(TrainService);
  private readonly favoritesService = inject(FavoritesService);
  private readonly clock = inject(ClockService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly storage = browserStorage();

  private readonly refreshInterval = 30 * 1000;
  readonly maxWalk = MAX_WALK_MINUTES;

  private readonly params = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  private readonly tripId = computed(() => this.params().get('id') ?? '');

  /** Read from the phone after the first render; null until then, or when there is no such trip. */
  readonly trip = signal<Trip | null>(null);
  readonly missing = signal(false);
  readonly ride = signal<ActiveRide | null>(null);

  private readonly legs = computed(() => (this.trip()?.legs ?? []).slice(0, MAX_TRIP_LEGS));
  readonly walks = computed(() => {
    const trip = this.trip();
    return trip ? tripWalks(trip) : [];
  });

  // ── What to ask CTA ──

  /** Whether leg `i`'s two stops are worth asking about right now. */
  private needsStops(i: number): boolean {
    const legs = this.legs();
    if (i >= legs.length) {
      return false;
    }
    const ride = this.ride();
    if (!ride) {
      return true;
    }
    if (i > ride.legIndex) {
      return true;
    }
    // The leg being ridden: only to find the vehicle at the alight stop when following it fails.
    return i === ride.legIndex && ride.alightedAt === undefined && this.followMissing();
  }

  private stopsUrl(i: number): string | undefined {
    if (!this.needsStops(i)) {
      return undefined;
    }
    const leg = this.legs()[i];
    return leg.mode === 'bus'
      ? this.busService.stopsArrivalsUrl([leg.boardId, leg.alightId])
      : this.trainService.arrivalsUrl(leg.boardId, leg.alightId);
  }

  // One resource per leg; phase one has at most two.
  private readonly stops0 = httpResource<unknown>(() => this.stopsUrl(0));
  private readonly stops1 = httpResource<unknown>(() => this.stopsUrl(1));
  private readonly stopsResources = [this.stops0, this.stops1];
  private readonly stopsReceived = [signal(0), signal(0)];

  private readonly ridingLeg = computed(() => {
    const ride = this.ride();
    return ride && ride.alightedAt === undefined ? this.legs()[ride.legIndex] : undefined;
  });

  /** The leg being ridden right now, or null. */
  readonly progressLeg = computed(() => this.ridingLeg() ? this.ride()!.legIndex : null);

  private readonly follow = httpResource<unknown>(() => {
    const ride = this.ride();
    const leg = this.ridingLeg();
    if (!ride || !leg) {
      return undefined;
    }
    return leg.mode === 'bus' ? this.busService.followUrl(+ride.vehicleId) : this.trainService.followUrl(ride.vehicleId);
  });
  private readonly followReceived = signal(0);

  private readonly followProgress = computed<RideProgress | null>(() => {
    const leg = this.ridingLeg();
    if (!leg || !this.follow.hasValue()) {
      return null;
    }
    const value = this.follow.value();
    return leg.mode === 'bus'
      ? busRideProgress((value as BustimeResponse)?.prd, leg, this.followReceived(), this.clock.now())
      : trainRideProgress(value as TrainApiResponse, leg, this.followReceived());
  });

  /** CTA answered, but following the vehicle by id gave nothing about the alight stop. */
  private readonly followMissing = computed(() =>
    !!this.ridingLeg() && (!!this.follow.error() || (this.follow.status() === 'resolved' && !this.followProgress())));

  /** How far along the ridden vehicle is: from following it, else from the alight stop's arrivals. */
  readonly progress = computed<RideProgress | null>(() => {
    const fromFollow = this.followProgress();
    if (fromFollow) {
      return fromFollow;
    }
    const ride = this.ride();
    const leg = this.ridingLeg();
    if (!ride || !leg) {
      return null;
    }
    const resource = this.stopsResources[ride.legIndex];
    if (!resource?.hasValue()) {
      return null;
    }
    const received = this.stopsReceived[ride.legIndex]();
    return leg.mode === 'bus'
      ? busAlightFromArrivals(resource.value() as BustimeResponse, leg, ride.vehicleId, received, this.clock.now())
      : trainAlightFromArrivals(resource.value() as TrainApiResponse, leg, ride.vehicleId, received);
  });

  /** The last time the ridden vehicle was predicted at the alight stop; kept when the prediction drops off. */
  private readonly lastAlight = signal<number | null>(null);

  readonly legOptions = computed<LegOption[][]>(() => this.legs().map((leg, i) => {
    const resource = this.stopsResources[i];
    if (!resource?.hasValue()) {
      return [];
    }
    const received = this.stopsReceived[i]();
    return leg.mode === 'bus'
      ? busLegOptions(resource.value() as BustimeResponse, leg, received, this.clock.now())
      : trainLegOptions(resource.value() as TrainApiResponse, leg, received);
  }));

  readonly story = computed(() => {
    const trip = this.trip();
    if (!trip) {
      return null;
    }
    return tripStory({ ...trip, legs: this.legs() }, this.legOptions(), this.walks(), this.ride(), this.progress(), this.clock.now());
  });

  readonly arrivalClock = computed(() => {
    const at = this.story()?.arrivalEpochMs ?? NaN;
    return Number.isFinite(at) ? formatClockTime(at) : '';
  });

  readonly legViews = computed<LegView[]>(() => {
    const ride = this.ride();
    const now = this.clock.now();
    const walks = this.walks();
    const allOptions = this.legOptions();
    return this.legs().map((leg, index) => {
      const state: LegView['state'] = !ride || index > ride.legIndex ? 'upcoming'
        : index === ride.legIndex && ride.alightedAt === undefined ? 'riding' : 'done';
      const resource = this.stopsResources[index];
      const rows = state === 'upcoming' ? allOptions[index].slice(0, 4).map(option => {
        const minutes = Math.round((option.boardEpochMs - now) / 60_000);
        let then = '';
        if (index === 0 && !ride && this.legs().length > 1) {
          const rest = planFrom(1, option.alightEpochMs + (walks[0] ?? 0) * 60_000, allOptions, walks);
          const next = rest.connections[0];
          then = next
            ? `Then the ${formatClockTime(next.option.boardEpochMs)} ${routeLabel(this.legs()[1])}, ${next.confidence}`
              + (Number.isFinite(rest.arrivalEpochMs) ? `. Arrive ${formatClockTime(rest.arrivalEpochMs)}` : '')
            : `No ${routeLabel(this.legs()[1])} listed to connect yet`;
        }
        return {
          option,
          minutes: minutes <= 1 ? 'Due' : `${minutes} min`,
          boardClock: formatClockTime(option.boardEpochMs),
          alightClock: formatClockTime(option.alightEpochMs),
          then
        };
      }) : [];
      return {
        index, leg, state, rows,
        label: routeLabel(leg),
        color: this.legColor(leg),
        loading: state === 'upcoming' && !!resource && resource.isLoading() && !resource.hasValue(),
        failed: state === 'upcoming' && !!resource?.error()
      };
    });
  });

  readonly refreshing = computed(() => this.follow.isLoading() || this.stops0.isLoading() || this.stops1.isLoading());

  constructor() {
    afterNextRender(() => this.load());

    effect(() => {
      if (this.follow.status() === 'resolved') {
        this.followReceived.set(Date.now());
      }
    });
    this.stopsResources.forEach((resource, i) => effect(() => {
      if (resource.status() === 'resolved') {
        this.stopsReceived[i].set(Date.now());
      }
    }));

    // Remember where the ridden vehicle was due at the alight stop; once CTA stops listing it there
    // and that time has come, the rider is off.
    effect(() => {
      const progress = this.progress();
      if (progress) {
        this.lastAlight.set(progress.alightEpochMs);
        return;
      }
      const last = this.lastAlight();
      const ride = this.ride();
      if (ride && ride.alightedAt === undefined && last !== null && this.followMissing()
        && this.clock.now() >= last - 60_000) {
        this.saveRide({ ...ride, alightedAt: last });
      }
    });

    const intervalId = setInterval(() => this.refresh(), this.refreshInterval);
    this.destroyRef.onDestroy(() => clearInterval(intervalId));
  }

  private load(): void {
    const trip = this.favoritesService.getTrip(this.tripId()) ?? null;
    this.trip.set(trip);
    this.missing.set(!trip);
    if (trip) {
      this.ride.set(readActiveRide(this.storage.get(ACTIVE_RIDE_KEY), trip.id, Date.now()));
    }
  }

  refresh(): void {
    if (this.ridingLeg()) {
      this.follow.reload();
    }
    this.stopsResources.forEach((resource, i) => {
      if (this.needsStops(i)) {
        resource.reload();
      }
    });
  }

  /** "I'm on this": the rider says which vehicle they are riding on this leg. */
  board(legIndex: number, vehicleId: string): void {
    const trip = this.trip();
    if (!trip) {
      return;
    }
    this.lastAlight.set(null);
    this.saveRide({ tripId: trip.id, legIndex, vehicleId, startedAt: Date.now() });
  }

  /** "I got off": ends the ride on this leg now, whatever CTA says. */
  gotOff(): void {
    const ride = this.ride();
    if (ride) {
      this.saveRide({ ...ride, alightedAt: Date.now() });
    }
  }

  /** "Not on it": back to choosing, as if the ride had never been marked. */
  notOnIt(): void {
    const ride = this.ride();
    if (!ride) {
      return;
    }
    const trip = this.trip();
    if (ride.legIndex > 0 && trip) {
      // Back to having got off the leg before, so the connection stays worked out.
      this.saveRide({ tripId: trip.id, legIndex: ride.legIndex - 1, vehicleId: '-', startedAt: ride.startedAt, alightedAt: Date.now() });
      return;
    }
    this.endTrip();
  }

  endTrip(): void {
    this.lastAlight.set(null);
    this.ride.set(null);
    try {
      localStorage.removeItem(ACTIVE_RIDE_KEY);
    } catch {
      // Nothing to clear where storage is blocked.
    }
  }

  changeWalk(index: number, delta: number): void {
    const trip = this.trip();
    if (!trip) {
      return;
    }
    const updated = withWalk(trip, index, (this.walks()[index] ?? 0) + delta);
    this.trip.set(updated);
    this.favoritesService.saveTrip(updated);
  }

  resetWalk(index: number): void {
    const trip = this.trip();
    if (!trip) {
      return;
    }
    const updated = withWalk(trip, index, null);
    this.trip.set(updated);
    this.favoritesService.saveTrip(updated);
  }

  isOwnWalk(index: number): boolean {
    const trip = this.trip();
    return !!trip && ownWalk(trip, index);
  }

  deleteTrip(): void {
    const trip = this.trip();
    if (!trip || !confirm(`Delete the trip "${trip.name}"?`)) {
      return;
    }
    this.endTrip();
    this.favoritesService.deleteTrip(trip.id);
    this.router.navigate(['/favorites']);
  }

  private saveRide(ride: ActiveRide): void {
    this.ride.set(ride);
    this.storage.set(ACTIVE_RIDE_KEY, JSON.stringify(ride));
  }

  private legColor(leg: TripLeg): string {
    const cssVar = leg.mode === 'train' ? TRAIN_LINE_CSS_MAP[leg.route] : undefined;
    return cssVar ? `var(${cssVar})` : 'var(--text-primary)';
  }
}
