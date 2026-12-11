import { Component, ChangeDetectionStrategy, signal, computed, inject, DestroyRef, afterNextRender } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { SlicePipe } from '@angular/common';
import { FavoritesService } from '../services/favorites.service';
import { OngoingTripService } from '../services/ongoing-trip.service';
import { Favorite } from '../services/Favorite';
import { Trip, TripLeg, tripRoutes } from '../services/trip/trip';
import { TRAIN_LINE_CSS_MAP } from '../trainResponse';
import { SuggestedStopComponent } from '../suggested-stop/suggested-stop.component';
import { HolidayTrainCardComponent } from '../holiday-train/holiday-train-card.component';

/** One ring or one ride on a trip's little route line, in the SVG's units. */
interface GlyphRide { y1: number; y2: number; color: string; }
interface GlyphStop { y: number; color: string; end: boolean; }

/** A trip as Favorites lists it: its name, what it rides, and the route line beside it. */
export interface TripRow {
  trip: Trip;
  routes: string;
  /** The trip the rider is on right now. */
  underWay: boolean;
  rides: GlyphRide[];
  stops: GlyphStop[];
}

/** The SVG's height; the rings sit 6 from each end. */
const GLYPH_HEIGHT = 56;

@Component({
  selector: 'app-favorites',
  templateUrl: './favorites.component.html',
  styleUrls: ['./favorites.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, SlicePipe, SuggestedStopComponent, HolidayTrainCardComponent]
})
export class FavoritesComponent {
  private readonly favoritesService = inject(FavoritesService);
  private readonly ongoing = inject(OngoingTripService);
  private readonly destroyRef = inject(DestroyRef);

  favorites = signal<Favorite[] | null>(null);
  /** Saved trips, listed above the stops; read with them after the first render. */
  trips = signal<Trip[]>([]);
  editing = signal(false);
  editableFavorites = signal<Favorite[]>([]);
  editableTrips = signal<Trip[]>([]);

  /** Each trip with the same route line the trip screen draws, shrunk to fit beside its name. */
  readonly tripRows = computed<TripRow[]>(() => this.trips().map(trip => {
    const underWay = this.ongoing.current()?.trip.id === trip.id;
    const legs = trip.legs;
    const step = (GLYPH_HEIGHT - 12) / legs.length;
    const y = (i: number) => 6 + i * step;
    return {
      trip,
      routes: tripRoutes(trip),
      underWay,
      rides: legs.map((leg, i) => ({ y1: y(i) + 5, y2: y(i + 1) - 5, color: this.legColor(leg) })),
      stops: [...legs.map((leg, i) => ({ y: y(i), color: this.legColor(leg), end: false })),
        { y: y(legs.length), color: this.legColor(legs[legs.length - 1]), end: true }]
    };
  }));

  constructor() {
    // Load after the first (hydration) render: getFavorites() emits cached favorites
    // synchronously via of(...), so deferring keeps the server render and client first
    // render identical.
    afterNextRender(() => this.loadFavorites());
  }

  private loadFavorites(): void {
    this.favoritesService.getFavorites()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((favorites: Array<Favorite>) => this.favorites.set(favorites));
    this.trips.set(this.favoritesService.getTrips());
  }

  toggleEdit(): void {
    if (!this.editing()) {
      this.favoritesService.getFavorites()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((favorites: Array<Favorite>) => this.editableFavorites.set([...favorites]));
      this.editableTrips.set(this.favoritesService.getTrips());
      this.editing.set(true);
    } else {
      this.favoritesService.reorderFavorites(this.editableFavorites());
      this.favoritesService.reorderTrips(this.editableTrips());
      this.loadFavorites();
      this.editing.set(false);
    }
  }

  deleteFavorite(index: number): void {
    const next = this.editableFavorites().filter((_, i) => i !== index);
    this.editableFavorites.set(next);
    this.favoritesService.reorderFavorites(next);
  }

  getTrainLineColor(route: string): string {
    const cssVar = TRAIN_LINE_CSS_MAP[route];
    return cssVar ? `var(${cssVar})` : 'var(--text-tertiary)';
  }

  moveFavorite(index: number, direction: number): void {
    const newIndex = index + direction;
    const current = this.editableFavorites();
    if (newIndex < 0 || newIndex >= current.length) return;
    const next = [...current];
    [next[index], next[newIndex]] = [next[newIndex], next[index]];
    this.editableFavorites.set(next);
    this.favoritesService.reorderFavorites(next);
  }

  deleteTrip(index: number): void {
    const trip = this.editableTrips()[index];
    if (!trip) return;
    this.editableTrips.set(this.editableTrips().filter((_, i) => i !== index));
    this.favoritesService.deleteTrip(trip.id);
    // Deleting the trip under way ends it: the pill goes with it.
    this.ongoing.reload();
  }

  moveTrip(index: number, direction: number): void {
    const newIndex = index + direction;
    const current = this.editableTrips();
    if (newIndex < 0 || newIndex >= current.length) return;
    const next = [...current];
    [next[index], next[newIndex]] = [next[newIndex], next[index]];
    this.editableTrips.set(next);
    this.favoritesService.reorderTrips(next);
  }

  private legColor(leg: TripLeg): string {
    const cssVar = leg.mode === 'train' ? TRAIN_LINE_CSS_MAP[leg.route] : undefined;
    return cssVar ? `var(${cssVar})` : 'var(--text-primary)';
  }
}
