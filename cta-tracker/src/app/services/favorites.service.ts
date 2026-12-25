import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import { map, switchMap, tap } from 'rxjs/operators';
import { Favorite } from './Favorite';
import { HttpClient, HttpHeaders, HttpResponse } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { ACTIVE_RIDE_KEY, Trip, splitFavorites } from './trip/trip';

@Injectable({
  providedIn: 'root'
})
export class FavoritesService {
  private readonly localStorageKey = 'favorites';
  private favorites: Observable<Array<Favorite>> | undefined;
  private readonly baseURL = environment.baseURL;
  private readonly saveFavoritesURL = `${this.baseURL}/savefavorites`;
  private readonly syncFavoritesURL = `${this.baseURL}/myfavorites`;

  constructor(private http: HttpClient) {}

  /**
   * The saved stops. Trips sit in the same saved list (so they survive Clear Cache and ride along
   * with sync) but are never handed out here: everything that reads favorites reads them as stops.
   */
  getFavorites(): Observable<Array<Favorite>> {
    if (this.favorites) {
      return this.favorites;
    }
    const saved = this.readSaved();
    if (saved) {
      this.favorites = of(splitFavorites(saved).stops);
      return this.favorites;
    }
    return of([]);
  }

  /** The saved trips, newest last. */
  getTrips(): Trip[] {
    return splitFavorites(this.readSaved()).trips;
  }

  getTrip(id: string): Trip | undefined {
    return this.getTrips().find(trip => trip.id === id);
  }

  /** Adds the trip, or replaces the saved one with the same id. */
  saveTrip(trip: Trip): void {
    const trips = this.getTrips();
    const index = trips.findIndex(saved => saved.id === trip.id);
    if (index < 0) {
      trips.push(trip);
    } else {
      trips[index] = trip;
    }
    this.writeAll(this.currentStops(), trips);
  }

  /** Deletes the trip, and the ride under way on it if there is one. */
  deleteTrip(id: string): void {
    this.writeAll(this.currentStops(), this.getTrips().filter(trip => trip.id !== id));
    try {
      const ride = JSON.parse(localStorage.getItem(ACTIVE_RIDE_KEY) ?? 'null');
      if (ride?.tripId === id) {
        localStorage.removeItem(ACTIVE_RIDE_KEY);
      }
    } catch {
      // A ride that cannot be read is left for the trip screen to ignore.
    }
  }

  /** Saves the trips in this order; the stops are kept as they are. */
  reorderTrips(trips: Trip[]): void {
    this.writeAll(this.currentStops(), trips);
  }

  private currentStops(): Favorite[] {
    return splitFavorites(this.readSaved()).stops;
  }

  private readSaved(): unknown[] | null {
    const raw = localStorage.getItem(this.localStorageKey);
    if (!raw) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      console.log('Unable to cast favorites');
      return null;
    }
  }

  private writeAll(stops: Favorite[], trips: Trip[]): void {
    localStorage.setItem(this.localStorageKey, JSON.stringify([...stops, ...trips]));
    this.favorites = of(stops);
  }

  addToFavorites(stop: Favorite): Observable<boolean> {
    const cachedFavorites = this.getFavorites();
    return this.search(stop).pipe(
      map((index: number) => {
        if (index < 0) {
          cachedFavorites.subscribe((favorites: Array<Favorite>) => {
            favorites[favorites.length] = stop;
            this.storeFavorites(favorites);
          });
          return true;
        } else {
          return false;
        }
      }));
  }

  removeFromFavorites(stop: Favorite): Observable<boolean> {
    const cachedFavorites = this.getFavorites();
    return this.search(stop).pipe(
      map((index: number) => {
        if (index >= 0) {
          cachedFavorites.subscribe((favorites: Array<Favorite>) => {
            favorites.splice(index, 1);
            this.storeFavorites(favorites);
          });
          return true;
        } else {
          return false;
        }
      }));
  }

  /** Saves the stops; the saved trips are kept as they are. */
  storeFavorites(favorites: Array<Favorite>): void {
    this.writeAll(splitFavorites(favorites).stops, this.getTrips());
  }

  search(stop: Favorite): Observable<number> {
    return this.getFavorites().pipe(
      map((favorites: Array<Favorite>) => {
        const stopType = stop.type || 'bus';
        for (let i = 0; i < favorites.length; i++) {
          const favType = favorites[i].type || 'bus';
          if (favorites[i].stopId === stop.stopId && favType === stopType) {
            return i;
          }
        }
        return -1;
      })
    );
  }

  /** The stored favorite matching `stop`, which carries fields `stop` itself may not (a destination). */
  findFavorite(stop: Favorite): Observable<Favorite | undefined> {
    return this.search(stop).pipe(
      switchMap((index: number) => this.getFavorites().pipe(map(favorites => favorites[index])))
    );
  }

  /** Saves or clears a favorite's destination, bus or train. A stop that is not a favorite is left alone. */
  setDestination(stop: Favorite, destStationId: string | null): void {
    this.search(stop).pipe(
      switchMap((index: number) => this.getFavorites().pipe(map(favorites => ({ index, favorites }))))
    ).subscribe(({ index, favorites }) => {
      if (index < 0) {
        return;
      }
      const { destStationId: _previous, ...rest } = favorites[index];
      favorites[index] = destStationId ? { ...rest, destStationId } : rest;
      this.storeFavorites(favorites);
    });
  }

  reorderFavorites(favorites: Array<Favorite>): void {
    this.storeFavorites(favorites);
  }

  // Nothing calls saveFavorites or syncFavorites since 1.29.0: Settings no longer offers favorites sync
  // (owner's call, December 2026). Kept in case it comes back; both need the server in node/.
  saveFavorites(phone: string, favorites: object): Observable<HttpResponse<string>> {
    // Trips ride along with the stops, so a phone that syncs gets them too.
    const payload = {
      id: phone,
      favorites: Array.isArray(favorites) ? [...splitFavorites(favorites).stops, ...this.getTrips()] : favorites
    };
    return this.http.post(this.saveFavoritesURL, payload, {
      headers: new HttpHeaders({ 'Content-Type': 'application/json' }),
      responseType: 'text',
      observe: 'response'
    });
  }

  syncFavorites(phone: string): Observable<HttpResponse<string>> {
    const payload = {
      id: phone
    };
    return this.http.post(this.syncFavoritesURL, payload, {
      headers: new HttpHeaders({ 'Content-Type': 'application/json' }),
      responseType: 'text',
      observe: 'response'
    }).pipe(tap((response: HttpResponse<string>) => {
      if (response.body) {
        try {
          const parsed = JSON.parse(response.body);
          if (Array.isArray(parsed)) {
            const { stops, trips } = splitFavorites(parsed);
            this.writeAll(stops, trips);
          }
        } catch {
          console.log('Unable to cast favorites');
        }
      }
    }));
  }
}
