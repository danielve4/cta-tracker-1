import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FavoritesService } from './favorites.service';
import { ClockService } from './clock.service';
import { ACTIVE_RIDE_KEY, ActiveRide, Trip, parseActiveRide } from './trip/trip';
import { UNDO_MS, ongoingTrip } from './trip/ongoing-trip';

/**
 * The trip under way, for every screen. The ride lives on the phone under ACTIVE_RIDE_KEY, as it
 * always has; this keeps it in a signal so the trip screen and the pill above the nav see the same
 * ride, and lets the pill end a trip with a moment to take that back.
 */
@Injectable({ providedIn: 'root' })
export class OngoingTripService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly favorites = inject(FavoritesService);
  private readonly clock = inject(ClockService);

  private readonly rideState = signal<ActiveRide | null>(null);
  private readonly tripsState = signal<Trip[]>([]);
  /** The ride ended from the pill, kept for UNDO_MS so it can be put back. */
  private readonly undoState = signal<{ ride: ActiveRide; until: number } | null>(null);
  private undoTimer: ReturnType<typeof setTimeout> | undefined;

  readonly ride = this.rideState.asReadonly();
  readonly undo = this.undoState.asReadonly();

  /** The ride under way and its trip; null when there is none or it is over. */
  readonly current = computed(() => ongoingTrip(this.rideState(), this.tripsState(), this.clock.now()));

  /**
   * Reads the ride and the trips again. Called on every navigation and whenever the app comes back to
   * the screen, since the trip screen, Favorites (deleting a trip) and Clear Cache all write storage.
   */
  reload(): void {
    if (!this.isBrowser) {
      return;
    }
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(ACTIVE_RIDE_KEY);
    } catch {
      // Storage blocked: no ride.
    }
    const ride = parseActiveRide(raw, Date.now());
    this.tripsState.set(this.favorites.getTrips());
    this.rideState.set(ride);
    if (ride && !ongoingTrip(ride, this.tripsState(), Date.now())) {
      // Got to its end long enough ago, or its trip is gone: the trip is over.
      this.clear();
    }
  }

  save(ride: ActiveRide): void {
    this.rideState.set(ride);
    this.dropUndo();
    try {
      localStorage.setItem(ACTIVE_RIDE_KEY, JSON.stringify(ride));
    } catch {
      // Kept in memory for this visit where storage is blocked.
    }
  }

  /** Ends the trip, as End trip on the trip screen does. */
  end(): void {
    this.dropUndo();
    this.clear();
  }

  /** Ends the trip from the pill, leaving Undo up for a few seconds. */
  endWithUndo(): void {
    const ride = this.rideState();
    if (!ride) {
      return;
    }
    this.clear();
    this.dropUndo();
    this.undoState.set({ ride, until: Date.now() + UNDO_MS });
    this.undoTimer = setTimeout(() => this.undoState.set(null), UNDO_MS);
  }

  /** Puts back the trip just ended from the pill. */
  takeBack(): void {
    const undo = this.undoState();
    if (undo) {
      this.save(undo.ride);
    }
  }

  private clear(): void {
    this.rideState.set(null);
    try {
      localStorage.removeItem(ACTIVE_RIDE_KEY);
    } catch {
      // Nothing to clear where storage is blocked.
    }
  }

  private dropUndo(): void {
    clearTimeout(this.undoTimer);
    this.undoState.set(null);
  }
}
