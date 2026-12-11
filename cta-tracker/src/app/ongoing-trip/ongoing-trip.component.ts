import { Component, ChangeDetectionStrategy, DestroyRef, afterNextRender, computed, effect, inject, signal } from '@angular/core';
import { httpResource } from '@angular/common/http';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs/operators';
import { BusService } from '../services/bus.service';
import { TrainService } from '../services/train.service';
import { ClockService } from '../services/clock.service';
import { OngoingTripService } from '../services/ongoing-trip.service';
import { RideProgress, TripLeg, pickConnection, samePass, stillToBoard, tripWalks, waitIsOver } from '../services/trip/trip';
import { OngoingLive, ongoingAsk, ongoingGlance, ongoingStage } from '../services/trip/ongoing-trip';
import {
  busAlightFromArrivals, busLegOptions, busRideProgress, trainAlightFromArrivals, trainLegOptions, trainRideProgress
} from '../services/trip/trip-options';
import { BustimeResponse } from '../busResponse';
import { TRAIN_LINE_CSS_MAP, TrainApiResponse } from '../trainResponse';

/**
 * The trip under way, on every screen but its own: what is happening, the time that matters next,
 * a tap back to the trip and an end button with a moment to undo. It asks CTA one thing every 30 s,
 * whichever the rider's stage needs, and moves the ride on by the same rules as the trip screen, so
 * the trip is where the rider left it when they go back. Renders nothing until after the first render,
 * since the prerendered screens cannot know about a ride.
 */
@Component({
  selector: 'app-ongoing-trip',
  templateUrl: './ongoing-trip.component.html',
  styleUrls: ['./ongoing-trip.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink]
})
export class OngoingTripComponent {
  private readonly router = inject(Router);
  private readonly ongoing = inject(OngoingTripService);
  private readonly busService = inject(BusService);
  private readonly trainService = inject(TrainService);
  private readonly clock = inject(ClockService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly refreshInterval = 30 * 1000;
  private readonly started = signal(false);
  private readonly url = signal('');

  readonly undo = computed(() => this.started() ? this.ongoing.undo() : null);

  /** The trip under way, unless its own screen (or its editor) is open. */
  readonly current = computed(() => {
    const current = this.started() ? this.ongoing.current() : null;
    if (!current) {
      return null;
    }
    const path = this.url().split(/[?#]/)[0];
    const own = `/trip/${encodeURIComponent(current.trip.id)}`;
    return path === own || path.startsWith(`${own}/`) ? null : current;
  });

  private readonly ask = computed(() => {
    const current = this.current();
    return current ? ongoingAsk(current.ride, current.trip.legs.length) : null;
  });

  private readonly askLeg = computed<TripLeg | null>(() => {
    const ask = this.ask();
    return ask ? this.current()?.trip.legs[ask.legIndex] ?? null : null;
  });

  // Asked by a computed URL string, so the request starts again only when the address changes.
  private readonly askUrl = computed(() => {
    const ask = this.ask();
    const leg = this.askLeg();
    const ride = this.current()?.ride;
    if (!ask || !leg || !ride) {
      return undefined;
    }
    if (ask.kind === 'follow') {
      return leg.mode === 'bus' ? this.busService.followUrl(+ride.vehicleId) : this.trainService.followUrl(ride.vehicleId);
    }
    return leg.mode === 'bus'
      ? this.busService.stopsArrivalsUrl([leg.boardId, leg.alightId])
      : this.trainService.arrivalsUrl(leg.boardId, leg.alightId);
  });
  private readonly answer = httpResource<unknown>(() => this.askUrl());
  private readonly received = signal(0);
  /** Where the ridden vehicle was last due at the alight stop, so the ride ends once it is no longer listed. */
  private readonly lastAlight = signal<number | null>(null);

  /** Following the ridden vehicle. */
  private readonly progress = computed<RideProgress | null>(() => {
    const leg = this.askLeg();
    if (this.ask()?.kind !== 'follow' || !leg || !this.answer.hasValue()) {
      return null;
    }
    const value = this.answer.value();
    return leg.mode === 'bus'
      ? busRideProgress((value as BustimeResponse)?.prd, leg, this.received(), this.clock.now())
      : trainRideProgress(value as TrainApiResponse, leg, this.received());
  });

  private readonly followMissing = computed(() => this.ask()?.kind === 'follow'
    && (!!this.answer.error() || (this.answer.hasValue() && !this.progress())));

  /** While waiting: the vehicle's time at the boarding stop, null once that stop no longer lists it. */
  private readonly atBoard = computed<number | null | undefined>(() => {
    const current = this.current();
    const leg = this.askLeg();
    if (!current || !leg || ongoingStage(current.ride, current.trip.legs.length) !== 'waiting'
      || !this.answer.hasValue() || this.answer.isLoading()) {
      return undefined;
    }
    const atBoard = { ...leg, alightId: leg.boardId };
    const value = this.answer.value();
    const found = leg.mode === 'bus'
      ? busAlightFromArrivals(value as BustimeResponse, atBoard, current.ride.vehicleId, this.received(), this.clock.now())
      : trainAlightFromArrivals(value as TrainApiResponse, atBoard, current.ride.vehicleId, this.received());
    return found && samePass(found.alightEpochMs, current.ride.boardAt) ? found.alightEpochMs : null;
  });

  /** Walking to the next ride: when the one the rider will likely catch leaves. */
  private readonly nextBoard = computed<number | null>(() => {
    const current = this.current();
    const leg = this.askLeg();
    if (!current || !leg || ongoingStage(current.ride, current.trip.legs.length) !== 'between' || !this.answer.hasValue()) {
      return null;
    }
    const { ride, trip } = current;
    const value = this.answer.value();
    const options = leg.mode === 'bus'
      ? busLegOptions(value as BustimeResponse, leg, this.received(), this.clock.now())
      : trainLegOptions(value as TrainApiResponse, leg, this.received());
    const ready = Math.max(this.clock.now(), (ride.alightedAt ?? 0) + (tripWalks(trip)[ride.legIndex] ?? 0) * 60_000);
    return pickConnection(ready, options)?.option.boardEpochMs ?? null;
  });

  readonly glance = computed(() => {
    const current = this.current();
    if (!current) {
      return null;
    }
    const live: OngoingLive = {
      boardEpochMs: this.atBoard() ?? undefined,
      alightEpochMs: this.progress()?.alightEpochMs ?? this.lastAlight(),
      nextBoardEpochMs: this.nextBoard()
    };
    const glance = ongoingGlance(current.trip, current.ride, live, this.clock.now());
    const leg = current.trip.legs[glance.legIndex];
    const cssVar = leg.mode === 'train' ? TRAIN_LINE_CSS_MAP[leg.route] : undefined;
    return { ...glance, color: cssVar ? `var(${cssVar})` : 'var(--text-primary)', link: `/trip/${current.trip.id}` };
  });

  constructor() {
    afterNextRender(() => {
      this.url.set(this.router.url);
      this.ongoing.reload();
      this.started.set(true);
      const onVisible = () => {
        if (document.visibilityState === 'visible') {
          this.ongoing.reload();
          this.refresh();
        }
      };
      document.addEventListener('visibilitychange', onVisible);
      const intervalId = setInterval(() => this.refresh(), this.refreshInterval);
      this.destroyRef.onDestroy(() => {
        document.removeEventListener('visibilitychange', onVisible);
        clearInterval(intervalId);
      });
    });

    this.router.events.pipe(filter(event => event instanceof NavigationEnd), takeUntilDestroyed()).subscribe(event => {
      this.url.set((event as NavigationEnd).urlAfterRedirects);
      if (this.started()) {
        // The trip screen, Favorites and Settings write the ride and the trips: read them afresh.
        this.ongoing.reload();
      }
    });

    effect(() => {
      if (this.answer.status() === 'resolved') {
        this.received.set(Date.now());
      }
    });

    // Screens that float things above the nav make room for the pill while it shows.
    effect(() => {
      if (this.started()) {
        document.documentElement.toggleAttribute('data-ongoing', !!this.current() || !!this.undo());
      }
    });

    // Got to the end long enough ago: the trip is over, and the pill goes.
    effect(() => {
      if (this.started() && this.ongoing.ride() && !this.ongoing.current()) {
        this.ongoing.reload();
      }
    });

    // The same rules as the trip screen, so the ride moves on while the rider is elsewhere.
    // Waiting: keep the vehicle's time at the stop; once the stop stops listing it and that time has
    // come, the rider is on it.
    effect(() => {
      const atBoard = this.atBoard();
      const ride = this.current()?.ride;
      if (atBoard === undefined || !ride?.waiting) {
        return;
      }
      if (atBoard !== null) {
        if (ride.boardAt === undefined || Math.abs(ride.boardAt - atBoard) >= 30_000) {
          this.ongoing.save({ ...ride, boardAt: atBoard });
        }
        return;
      }
      if (waitIsOver(false, ride.boardAt, this.clock.now())) {
        this.lastAlight.set(null);
        this.ongoing.save({ tripId: ride.tripId, legIndex: ride.legIndex, vehicleId: ride.vehicleId, startedAt: Date.now() });
      }
    });

    // Riding: following it shows the boarding stop still ahead, so it goes back to being waited for.
    effect(() => {
      const ride = this.current()?.ride;
      if (!ride || ride.waiting || ride.alightedAt !== undefined) {
        return;
      }
      const boardAt = stillToBoard(this.progress(), this.clock.now());
      if (boardAt !== null) {
        this.lastAlight.set(null);
        this.ongoing.save({
          tripId: ride.tripId, legIndex: ride.legIndex, vehicleId: ride.vehicleId, startedAt: ride.startedAt,
          waiting: true, boardAt
        });
      }
    });

    // Riding: once CTA stops listing it at the alight stop and its time there has come, the rider is off.
    effect(() => {
      const progress = this.progress();
      if (progress) {
        this.lastAlight.set(progress.alightEpochMs);
        return;
      }
      const last = this.lastAlight();
      const ride = this.current()?.ride;
      if (ride && !ride.waiting && ride.alightedAt === undefined && last !== null && this.followMissing()
        && this.clock.now() >= last - 60_000) {
        this.ongoing.save({ ...ride, alightedAt: last });
        this.lastAlight.set(null);
      }
    });
  }

  private refresh(): void {
    if (this.askUrl()) {
      this.answer.reload();
    }
  }

  end(): void {
    this.lastAlight.set(null);
    this.ongoing.endWithUndo();
  }

  takeBack(): void {
    this.ongoing.takeBack();
  }
}
