import { Component, ChangeDetectionStrategy, signal, computed, inject, afterNextRender } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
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
import {
  MAX_TRIP_LEGS, Trip, TripLeg, TripMode, defaultTripName, newTripId, routeLabel, walkMinutesFor
} from '../services/trip/trip';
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

/** One ride in the builder. */
interface BuilderRide {
  start: LegStart;
  /** Where the rider gets off, or null until picked. */
  alight: string | null;
  /** The name saved with a trip being changed, until the ride's stop list is in. */
  alightName?: string;
  /** Feet from the last ride's stop to this one; null for the first ride or when unknown. */
  feet: number | null;
  /** The walk to this ride, worked out from the feet. */
  walkMinutes: number;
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
  private readonly route = inject(ActivatedRoute);

  readonly favorites = signal<Favorite[] | null>(null);
  /** The saved bus stop lists, read once from the phone: where nearby bus stops come from. */
  private readonly savedLists = signal<{ key: string; value: string | null }[]>([]);
  private readonly trainData = toSignal(this.trainService.getComprehensiveData(), { initialValue: null });

  /** The rides picked so far, in order: where each starts and where the rider gets off. */
  readonly rides = signal<BuilderRide[]>([]);
  /** The rider tapped Add a connection and is picking one. */
  readonly connecting = signal(false);
  private readonly typedName = signal<string | null>(null);
  /** The saved trip being changed, or null for a new one. */
  readonly editing = signal<Trip | null>(null);
  readonly maxLegs = MAX_TRIP_LEGS;

  constructor() {
    afterNextRender(() => {
      this.favoritesService.getFavorites().subscribe(favorites => this.favorites.set(favorites));
      this.savedLists.set(this.readSavedLists());
      const id = this.route.snapshot.paramMap.get('id');
      const trip = id ? this.favoritesService.getTrip(id) : undefined;
      if (trip) {
        this.editing.set(trip);
        // A name the rider never changed keeps following the stops, so a changed trip is renamed with them.
        this.typedName.set(trip.name === defaultTripName(trip.legs) ? null : trip.name);
        this.rides.set(trip.legs.slice(0, MAX_TRIP_LEGS).map((leg, i) => ({
          start: {
            mode: leg.mode, route: leg.route, direction: leg.direction,
            stopId: leg.boardId, stopName: leg.boardName
          },
          alight: leg.alightId,
          alightName: leg.alightName,
          feet: i > 0 ? trip.transferFeet?.[i - 1] ?? null : null,
          walkMinutes: i > 0 ? walkMinutesFor(trip.transferFeet?.[i - 1] ?? NaN, leg.mode) : 0
        })));
      }
    });
  }

  // ── Each ride's stops, for the "get off at" list and the coordinates ──

  private readonly busStops = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => rxResource({
    params: () => {
      const ride = this.rides()[i];
      return ride?.start.mode === 'bus' ? { route: ride.start.route, direction: ride.start.direction } : undefined;
    },
    stream: ({ params }) => this.busService.stops(params.route, params.direction)
  }));

  /** The route's patterns, so a bus ride's stops can be listed in the order the bus reaches them. */
  private readonly patterns = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => rxResource({
    params: () => {
      const ride = this.rides()[i];
      return ride?.start.mode === 'bus' ? { route: ride.start.route } : undefined;
    },
    stream: ({ params }) => this.busService.patterns(params.route)
  }));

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
  private alightOptions(leg: LegStart | undefined, busStops: Stop[], patterns: PatternsResponse | null): DestinationOption[] {
    if (!leg) {
      return [];
    }
    return leg.mode === 'bus'
      ? busStopsAhead(patterns, leg.direction, leg.stopId, busDestinationStops(busStops, leg.stopId)).options
      : destinationStations(this.trainData(), leg.route, leg.stopId);
  }

  /** One row per ride: what the template draws. */
  readonly rideRows = computed(() => this.rides().map((ride, i) => {
    const options = this.alightOptions(ride.start, this.stopsOf(this.busStops[i]), this.patternsOf(this.patterns[i]));
    return {
      ride,
      index: i,
      options,
      alightName: options.find(option => option.id === ride.alight)?.name ?? ride.alightName ?? '',
      stops: this.stopCount(ride.start, ride.alight, this.patternsOf(this.patterns[i])),
      color: this.candidateColor(ride.start),
      last: i === this.rides().length - 1
    };
  }));

  /** How many stops a picked ride reaches, for the ride's line: "9 stops". Empty when unknown. */
  private stopCount(leg: LegStart, alightId: string | null, patterns: PatternsResponse | null): string {
    if (!alightId) {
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

  /** Where the last ride ends, on the map: where a connection starts from. */
  private readonly lastAlightPoint = computed(() => {
    const rides = this.rides();
    const i = rides.length - 1;
    const ride = rides[i];
    if (!ride?.alight) {
      return null;
    }
    if (ride.start.mode === 'train') {
      const station = this.trainData()?.stations?.[ride.alight];
      return station ? { lat: station.latitude, lon: station.longitude } : null;
    }
    const stop = this.stopsOf(this.busStops[i]).find(s => String(s.stpid) === ride.alight);
    return stop ? { lat: Number(stop.lat), lon: Number(stop.lon) } : null;
  });

  readonly lastAlightName = computed(() => {
    const rows = this.rideRows();
    return rows.length ? rows[rows.length - 1].alightName : '';
  });

  readonly candidates = computed<Candidate[]>(() => {
    const point = this.lastAlightPoint();
    const rides = this.rides();
    const leg = rides[rides.length - 1]?.start;
    if (!point || !leg) {
      return [];
    }
    const all = [...trainCandidates(this.trainData()), ...busCandidates(this.savedLists())];
    return nearbyConnections(point, all, leg);
  });

  readonly legs = computed<TripLeg[]>(() => {
    const legs: TripLeg[] = [];
    for (const row of this.rideRows()) {
      if (!row.ride.alight) {
        break;
      }
      legs.push(this.leg(row.ride.start, row.ride.alight, row.alightName));
    }
    return legs;
  });

  /** Every ride has where it ends and no connection is being picked. */
  readonly ready = computed(() => {
    const rides = this.rides();
    return rides.length > 0 && this.legs().length === rides.length && !this.connecting();
  });

  /** Another ride can be added after the last one. */
  readonly canConnect = computed(() => {
    const rides = this.rides();
    return rides.length > 0 && rides.length < MAX_TRIP_LEGS && !!rides[rides.length - 1].alight;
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
    // A favorite that already has a destination is most of a trip already.
    this.rides.set([{
      start: {
        mode: favorite.type === 'train' ? 'train' : 'bus',
        route: favorite.route,
        direction: favorite.type === 'train' ? '' : favorite.direction,
        stopId: String(favorite.stopId),
        stopName: favorite.stopName
      },
      alight: favorite.destStationId ?? null,
      feet: null,
      walkMinutes: 0
    }]);
    this.connecting.set(false);
  }

  changeFirst(): void {
    this.rides.set([]);
    this.connecting.set(false);
  }

  /** A new place to get off changes where the next ride can start, so the rides after it go. */
  pickAlight(index: number, id: string | null): void {
    this.rides.update(rides => rides.slice(0, index + 1).map((ride, i) =>
      i === index ? { ...ride, alight: id, alightName: undefined } : ride));
    this.connecting.set(false);
  }

  pickConnection(candidate: Candidate): void {
    this.rides.update(rides => [...rides, {
      start: candidate, alight: null, feet: candidate.feet, walkMinutes: candidate.walkMinutes
    }].slice(0, MAX_TRIP_LEGS));
    this.connecting.set(false);
  }

  /** Drops this connection and everything after it, and lists what else is within a walk. */
  changeConnection(index: number): void {
    this.rides.update(rides => rides.slice(0, index));
    this.connecting.set(true);
  }

  /** Drops this connection and everything after it. */
  removeConnection(index: number): void {
    this.rides.update(rides => rides.slice(0, index));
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
    const before = this.editing();
    const rides = this.rides();
    const feet = rides.slice(1).map(ride => ride.feet === null ? null : Math.round(ride.feet));
    // A walk the rider set stays wherever both ends of it are unchanged.
    const walks = legs.slice(1).map((leg, i) => {
      const old = before?.legs;
      const same = old && old[i + 1] && old[i].alightId === legs[i].alightId && old[i].route === legs[i].route
        && old[i + 1].boardId === leg.boardId && old[i + 1].route === leg.route;
      return same ? before?.walkMinutes?.[i] ?? null : null;
    });
    const trip: Trip = {
      type: 'trip',
      id: before?.id ?? newTripId(Date.now(), Math.random()),
      name: this.name().trim() || defaultTripName(legs),
      legs,
      ...(legs.length > 1 && { transferFeet: feet }),
      ...(walks.some(walk => walk !== null) && { walkMinutes: walks })
    };
    this.favoritesService.saveTrip(trip);
    this.router.navigate(['/trip', trip.id], { replaceUrl: !!before });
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
