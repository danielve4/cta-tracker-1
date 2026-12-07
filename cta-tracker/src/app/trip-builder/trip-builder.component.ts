import { Component, ChangeDetectionStrategy, signal, computed, inject, afterNextRender } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { FavoritesService } from '../services/favorites.service';
import { BusService } from '../services/bus.service';
import { TrainService } from '../services/train.service';
import { Favorite } from '../services/Favorite';
import { busDestinationStops } from '../services/bus-destination';
import { busStopsAhead, stopsRidden } from '../services/trip/trip-stops';
import type { PatternsResponse } from '../services/bus-follow-fallback';
import { destinationStations, shortStationName } from '../train-arrivals/destination-eta';
import { DestinationPickerComponent } from '../destination-picker/destination-picker.component';
import { DestinationOption } from '../services/destination-search';
import { BustimeResponse, Stop } from '../busResponse';
import { TRAIN_LINE_CSS_MAP, TRAIN_ROUTE_ID_TO_LINE_NAME } from '../trainResponse';
import { Trip, TripLeg, TripMode, defaultTripName, newTripId, routeLabel } from '../services/trip/trip';
import {
  BUS_STOPS_KEY_PREFIX, Candidate, busCandidates, nearbyConnections, trainCandidates
} from '../services/trip/trip-candidates';

/** Where a leg starts: a saved stop for the first ride, a nearby stop or station for the connection. */
interface LegStart {
  mode: TripMode;
  route: string;
  direction: string;
  stopId: string;
  stopName: string;
}

@Component({
  selector: 'app-trip-builder',
  templateUrl: './trip-builder.component.html',
  styleUrls: ['../trip/trip-line.css', './trip-builder.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DestinationPickerComponent]
})
export class TripBuilderComponent {
  private readonly favoritesService = inject(FavoritesService);
  private readonly busService = inject(BusService);
  private readonly trainService = inject(TrainService);
  private readonly router = inject(Router);

  readonly favorites = signal<Favorite[] | null>(null);
  /** The saved bus stop lists, read once from the phone: where nearby bus stops come from. */
  private readonly savedLists = signal<{ key: string; value: string | null }[]>([]);
  private readonly trainData = toSignal(this.trainService.getComprehensiveData(), { initialValue: null });

  readonly first = signal<LegStart | null>(null);
  readonly firstAlight = signal<string | null>(null);
  readonly second = signal<Candidate | null>(null);
  readonly secondAlight = signal<string | null>(null);
  /** The rider tapped Add a connection and is picking one. */
  readonly connecting = signal(false);
  private readonly typedName = signal<string | null>(null);

  constructor() {
    afterNextRender(() => {
      this.favoritesService.getFavorites().subscribe(favorites => this.favorites.set(favorites));
      this.savedLists.set(this.readSavedLists());
    });
  }

  // ── A leg's stops, for the "get off at" list and the coordinates ──

  private readonly firstBusStops = rxResource({
    params: () => {
      const leg = this.first();
      return leg?.mode === 'bus' ? { route: leg.route, direction: leg.direction } : undefined;
    },
    stream: ({ params }) => this.busService.stops(params.route, params.direction)
  });

  private readonly secondBusStops = rxResource({
    params: () => {
      const leg = this.second();
      return leg?.mode === 'bus' ? { route: leg.route, direction: leg.direction } : undefined;
    },
    stream: ({ params }) => params ? this.busService.stops(params.route, params.direction) : of(null)
  });

  /** The route's patterns, so a bus leg's stops can be listed in the order the bus reaches them. */
  private readonly firstPatterns = rxResource({
    params: () => {
      const leg = this.first();
      return leg?.mode === 'bus' ? { route: leg.route } : undefined;
    },
    stream: ({ params }) => this.busService.patterns(params.route)
  });

  private readonly secondPatterns = rxResource({
    params: () => {
      const leg = this.second();
      return leg?.mode === 'bus' ? { route: leg.route } : undefined;
    },
    stream: ({ params }) => params ? this.busService.patterns(params.route) : of(null)
  });

  private patternsOf(resource: { hasValue(): boolean; value(): PatternsResponse | null | undefined }): PatternsResponse | null {
    return resource.hasValue() ? resource.value() ?? null : null;
  }

  private stopsOf(resource: { hasValue(): boolean; value(): BustimeResponse | null | undefined }): Stop[] {
    return resource.hasValue() ? resource.value()?.stops ?? [] : [];
  }

  /**
   * Where the rider can get off: a bus's stops after this one, in the order the bus reaches them
   * (by name until the route's patterns are in), or a train line's stations in line order.
   */
  private alightOptions(leg: LegStart | null, busStops: Stop[], patterns: PatternsResponse | null): DestinationOption[] {
    if (!leg) {
      return [];
    }
    return leg.mode === 'bus'
      ? busStopsAhead(patterns, leg.direction, leg.stopId, busDestinationStops(busStops, leg.stopId)).options
      : destinationStations(this.trainData(), leg.route, leg.stopId);
  }

  readonly firstOptions = computed(() =>
    this.alightOptions(this.first(), this.stopsOf(this.firstBusStops), this.patternsOf(this.firstPatterns)));
  readonly secondOptions = computed(() =>
    this.alightOptions(this.second(), this.stopsOf(this.secondBusStops), this.patternsOf(this.secondPatterns)));

  /** How many stops a picked ride reaches, for the ride's line: "9 stops". Empty when unknown. */
  private stopCount(leg: LegStart | null, alightId: string | null, patterns: PatternsResponse | null): string {
    if (!leg || !alightId) {
      return '';
    }
    let count: number | null;
    if (leg.mode === 'bus') {
      const ahead = busStopsAhead(patterns, leg.direction, leg.stopId, []);
      const at = ahead.options.findIndex(option => option.id === alightId);
      count = ahead.inOrder && at >= 0 ? at + 1 : null;
    } else {
      const line = TRAIN_ROUTE_ID_TO_LINE_NAME[leg.route];
      count = stopsRidden(this.trainData()?.stopSequences?.[line]?.stops, leg.stopId, alightId);
    }
    return count ? `${count} ${count === 1 ? 'stop' : 'stops'}` : '';
  }

  readonly firstStops = computed(() => this.stopCount(this.first(), this.firstAlight(), this.patternsOf(this.firstPatterns)));
  readonly secondStops = computed(() => this.stopCount(this.second(), this.secondAlight(), this.patternsOf(this.secondPatterns)));

  private nameOf(options: DestinationOption[], id: string | null): string {
    return options.find(option => option.id === id)?.name ?? '';
  }

  readonly firstAlightName = computed(() => this.nameOf(this.firstOptions(), this.firstAlight()));
  readonly secondAlightName = computed(() => this.nameOf(this.secondOptions(), this.secondAlight()));

  /** Where the first ride ends, on the map. */
  private readonly firstAlightPoint = computed(() => {
    const leg = this.first();
    const id = this.firstAlight();
    if (!leg || !id) {
      return null;
    }
    if (leg.mode === 'train') {
      const station = this.trainData()?.stations?.[id];
      return station ? { lat: station.latitude, lon: station.longitude } : null;
    }
    const stop = this.stopsOf(this.firstBusStops).find(s => String(s.stpid) === id);
    return stop ? { lat: Number(stop.lat), lon: Number(stop.lon) } : null;
  });

  readonly candidates = computed<Candidate[]>(() => {
    const point = this.firstAlightPoint();
    const leg = this.first();
    if (!point || !leg) {
      return [];
    }
    const all = [...trainCandidates(this.trainData()), ...busCandidates(this.savedLists())];
    return nearbyConnections(point, all, leg);
  });

  readonly legs = computed<TripLeg[]>(() => {
    const first = this.first();
    const firstAlight = this.firstAlight();
    if (!first || !firstAlight) {
      return [];
    }
    const legs: TripLeg[] = [this.leg(first, firstAlight, this.firstAlightName())];
    const second = this.second();
    const secondAlight = this.secondAlight();
    if (second && secondAlight) {
      legs.push(this.leg(second, secondAlight, this.secondAlightName()));
    }
    return legs;
  });

  /** Ready to save: one ride with no connection being added, or a ride and its connection. */
  readonly ready = computed(() => {
    const legs = this.legs();
    return legs.length === 2 || (legs.length === 1 && !this.second() && !this.connecting());
  });

  readonly name = computed(() => this.typedName() ?? defaultTripName(this.legs()));

  // ── Wording ──

  favoriteLabel(favorite: Favorite): string {
    return favorite.type === 'train' ? routeLabel({ mode: 'train', route: favorite.route }) : `#${favorite.route} bus`;
  }

  favoriteColor(favorite: Favorite): string {
    const cssVar = favorite.type === 'train' ? TRAIN_LINE_CSS_MAP[favorite.route] : undefined;
    return cssVar ? `var(${cssVar})` : 'var(--text-primary)';
  }

  candidateLabel(candidate: LegStart): string {
    return candidate.mode === 'bus' ? `#${candidate.route} bus ${candidate.direction}` : routeLabel(candidate);
  }

  candidateColor(candidate: LegStart): string {
    const cssVar = candidate.mode === 'train' ? TRAIN_LINE_CSS_MAP[candidate.route] : undefined;
    return cssVar ? `var(${cssVar})` : 'var(--text-primary)';
  }

  // ── Picking ──

  pickFirst(favorite: Favorite): void {
    this.first.set({
      mode: favorite.type === 'train' ? 'train' : 'bus',
      route: favorite.route,
      direction: favorite.type === 'train' ? '' : favorite.direction,
      stopId: String(favorite.stopId),
      stopName: favorite.stopName
    });
    // A favorite that already has a destination is most of a trip already.
    this.firstAlight.set(favorite.destStationId ?? null);
    this.clearSecond();
  }

  changeFirst(): void {
    this.first.set(null);
    this.firstAlight.set(null);
    this.clearSecond();
  }

  pickFirstAlight(id: string | null): void {
    this.firstAlight.set(id);
    this.clearSecond();
  }

  pickSecond(candidate: Candidate): void {
    this.second.set(candidate);
    this.secondAlight.set(null);
    this.connecting.set(false);
  }

  clearSecond(): void {
    this.second.set(null);
    this.secondAlight.set(null);
    this.connecting.set(false);
  }

  setName(value: string): void {
    this.typedName.set(value);
  }

  save(): void {
    const legs = this.legs();
    if (!this.ready()) {
      return;
    }
    const second = this.second();
    const trip: Trip = {
      type: 'trip',
      id: newTripId(Date.now(), Math.random()),
      name: this.name().trim() || defaultTripName(legs),
      legs,
      ...(legs.length > 1 && second && { transferFeet: [Math.round(second.feet)] })
    };
    this.favoritesService.saveTrip(trip);
    this.router.navigate(['/trip', trip.id]);
  }

  private leg(start: LegStart, alightId: string, alightName: string): TripLeg {
    const short = (name: string) => start.mode === 'train' ? shortStationName(name) : name;
    return {
      mode: start.mode,
      route: start.route,
      direction: start.direction,
      boardId: start.stopId,
      boardName: short(start.stopName),
      alightId,
      alightName: short(alightName || alightId)
    };
  }

  private readSavedLists(): { key: string; value: string | null }[] {
    const lists: { key: string; value: string | null }[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(BUS_STOPS_KEY_PREFIX)) {
          lists.push({ key, value: localStorage.getItem(key) });
        }
      }
    } catch {
      // Storage blocked: only train stations can be offered.
    }
    return lists;
  }
}
