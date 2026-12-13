import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, untracked, DestroyRef } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { DatePipe } from '@angular/common';
import { BusService } from '../services/bus.service';
import { BustimeResponse, Error } from '../busResponse';
import { map } from 'rxjs/operators';
import { FavoritesService } from '../services/favorites.service';
import { ClockService } from '../services/clock.service';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { busArrivalTimes } from '../services/arrival-time';
import { BusChange, busChange, forRiders, isCanceled } from '../services/bus-change';
import { formatDistance } from '../services/distance';
import { BusDetoursResponse, activeDetours, detourAlerts } from '../services/bus-detours';
import { Favorite } from '../services/Favorite';
import { StopViewTrackerService } from '../services/prediction/stop-view-tracker.service';
import { AlertsService } from '../services/alerts.service';
import { CtaAlertsResponse, ServiceAlert, normalizeAlerts, sortBySeverity } from '../services/alerts/alert-model';
import { AlertsBannerComponent } from '../alerts-banner/alerts-banner.component';
import { ArtService } from '../services/art.service';
import { artworkByline } from '../services/art/art-catalog';
import { busPaint } from '../services/art/art-paint';
import { galleryGround } from '../services/art/gallery-ground';
import { soonestArrival } from '../services/art/art-moment';
import { ThemeService } from '../services/theme.service';
import { AmbientService } from '../services/ambient.service';
import { ArtPlateComponent } from '../art-plate/art-plate.component';
import { StackedHeadwayComponent } from '../stacked-headway/stacked-headway.component';
import { BusHeadwayInput, busHeadwayGroups } from '../stacked-headway/stacked-headway';
import { DestinationPickerComponent } from '../destination-picker/destination-picker.component';
import { busDestinationEta, busDestinationStops, busStopShare, matchBusDestination } from '../services/bus-destination';
import { LiveFeedService } from '../services/live-feed/live-feed.service';
import { shortStationName } from '../train-arrivals/destination-eta';
import { BusScheduleResponse, scheduledHeadwayGroups, upcomingDepartures } from '../services/bus-schedule';
import { HeadwayPanelGroup, withSwings, withTimetable } from '../stacked-headway/stacked-headway';
import { EtaSwingService } from '../services/eta-swing.service';
import {
  TimetableResponse, busWayFor, minutesAlong, scheduleNote, scheduledTimes, serviceLine,
  busTripKey, timetableAlongUrl, timetableLateUrl, timetableStopUrl
} from '../services/timetable';
import { environment } from '../../environments/environment';

/** How often each side channel is asked, at most; arrivals themselves are every 30 s. */
const ALERTS_EVERY_MS = 90_000; // the alerts Worker keeps CTA's answer this long
const DETOURS_EVERY_MS = 5 * 60_000; // the API Worker keeps CTA's detours this long
const TIMETABLE_EVERY_MS = 10 * 60_000; // the timetable's line moves with the hour, not the minute

interface BusArrivalDisplay extends BusHeadwayInput {
  apiArrivalTime: string;
  /** What CTA changed about this bus (canceled, express, short trip...), or null. */
  change: BusChange | null;
}

@Component({
  selector: 'app-arrivals',
  templateUrl: './arrivals.component.html',
  styleUrls: ['../arrivals-gallery.css', './arrivals.component.css'],
  // The room is bound here and drawn in arrivals-gallery.css: the wall's colour comes from the
  // stop's artwork, the plaster and linen are generated per stop, and the paint is the artwork's
  // colour too, since a bus has no line colour of its own.
  host: {
    '[style.--paint]': 'paint()',
    '[style.--wall]': 'room().wall',
    '[style.--plaster]': 'ground().plaster',
    '[style.--linen]': 'ground().linen',
    '[style.--title-mark]': 'ground().titleMark'
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, AlertsBannerComponent, ArtPlateComponent, StackedHeadwayComponent, DestinationPickerComponent]
})
export class ArrivalsComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly busService = inject(BusService);
  private readonly favoritesService = inject(FavoritesService);
  private readonly clock = inject(ClockService);
  protected readonly prefs = inject(DisplayPreferencesService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tracker = inject(StopViewTrackerService);
  private readonly alertsService = inject(AlertsService);
  private readonly artService = inject(ArtService);
  private readonly theme = inject(ThemeService);
  private readonly ambient = inject(AmbientService);
  private readonly feed = inject(LiveFeedService);

  readonly skeletonCards = [0, 1, 2];

  private readonly routeParams = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  forRoute = computed(() => this.routeParams().get('route') ?? '');
  forDirection = computed(() => this.routeParams().get('direction') ?? '');
  forStopId = computed(() => +(this.routeParams().get('stopId') ?? 0));
  forStopName = computed(() => this.routeParams().get('stopName') ?? '');
  /** The label's second line: "Route 66, Eastbound". */
  stopLine = computed(() => [this.forRoute() && `Route ${this.forRoute()}`, this.forDirection()].filter(Boolean).join(', '));

  /** Today's piece for this stop. A bus has no line colour, so the screen takes its colour from the piece. */
  art = computed(() => {
    const stopId = this.forStopId();
    return stopId ? this.artService.pick({ kind: 'bus', stopId: String(stopId) }) : null;
  });
  /** "Water Lilies" and "Claude Monet, 1906", for the line under the picture. */
  artCredit = computed(() => {
    const work = this.art()?.work;
    return work ? { title: work.title, byline: artworkByline(work) } : null;
  });
  /** Long names are set smaller, so they do not run to five lines beside the picture. */
  longName = computed(() => this.forStopName().length > 20);

  ground = computed(() => galleryGround(`bus:${this.forStopId()}`, this.art()?.work, this.theme.resolvedTheme()));
  /**
   * The wall: a bus has no line colour, so its room wears what every other screen does (the month's
   * colour and pattern, and the day's light). With both Background switches off it falls back to
   * the wall painted from the artwork.
   */
  room = computed(() => {
    const page = this.ambient.page();
    if (page) {
      return { wall: page.ground, wallSeen: page.colour, texture: page.texture, repeat: page.repeat };
    }
    const { wall, wallSeen, plaster } = this.ground();
    return { wall, wallSeen, texture: `${plaster}, linear-gradient(${wall}, ${wall})`, repeat: 'repeat' };
  });
  paint = computed(() => busPaint(this.art()?.work, this.theme.resolvedTheme()));

  // This stop's arrivals, and the picked destination's in the same request (Bus Tracker takes up
  // to ten stops), so a destination costs nothing extra. Any other screen asking the same stops,
  // like a trip waiting here, shares the answer. Picking a destination keeps the buses on screen
  // while the first answer with it loads.
  private readonly answer = this.feed.watch<BustimeResponse>(() => {
    const stopId = this.forStopId();
    const destination = this.destination();
    return !stopId ? undefined
      : destination ? this.busService.stopsArrivalsUrl([String(stopId), destination.id])
        : this.busService.arrivalsUrl(stopId);
  }, { hold: (previous, next) => firstStop(previous) === firstStop(next) });
  /** This stop's share of the answer, read as if it had been asked alone. */
  private readonly arrivals = computed(() =>
    this.answer.hasValue() ? busStopShare(this.answer.value(), this.forStopId()) : undefined);

  /**
   * The rider's pick, a stop further along this route and direction. Favorites restore and save it;
   * any other stop keeps it only for the visit. Read through `destination`, which drops a stored id
   * that is no longer on this route's list.
   */
  private readonly destinationId = signal<string | null>(null);

  // The picker's list: the saved route stop list the Stops screen already uses, so opening a stop
  // usually asks CTA for nothing more.
  private readonly stopsResource = rxResource({
    params: () => {
      const route = this.forRoute();
      const direction = this.forDirection();
      return route && direction ? { route, direction } : undefined;
    },
    stream: ({ params }) => this.busService.stops(params.route, params.direction)
  });

  // Minutes from this stop to each later one, by CTA's timetable, shown beside the picker's stops.
  private readonly alongResource = this.feed.watch<TimetableResponse>(() =>
    this.forStopId() ? timetableAlongUrl(environment.ctaBaseURL, this.forRoute(), this.forStopId()) : undefined,
  { everyMs: Infinity });

  destinationOptions = computed(() => {
    const options = busDestinationStops(
      this.stopsResource.hasValue() ? this.stopsResource.value().stops : null, this.forStopId());
    const minutes = minutesAlong(this.alongResource.value(), this.forRoute());
    return minutes.size
      ? options.map(option => minutes.has(option.id) ? { ...option, detail: `${minutes.get(option.id)} min` } : option)
      : options;
  });
  destination = computed(() => {
    const id = this.destinationId();
    return id ? this.destinationOptions().find(option => option.id === id) ?? null : null;
  });
  destinationChipText = computed(() => {
    const destination = this.destination();
    return destination ? `To ${shortStationName(destination.name)}` : 'Destination';
  });

  // The destination's own predictions, from the same answer. A stop CTA has nothing for only leaves
  // the buses without a destination time.
  private readonly destinationPrds = computed(() => {
    const destination = this.destination();
    return destination && this.answer.hasValue()
      ? busStopShare(this.answer.value(), destination.id)?.prd ?? []
      : [];
  });

  private readonly alertsResource = this.feed.watch<CtaAlertsResponse>(() => {
    const route = this.forRoute();
    return route ? this.alertsService.routeAlertsUrl(route) : undefined;
  }, { everyMs: ALERTS_EVERY_MS });

  private readonly detoursResource = this.feed.watch<BusDetoursResponse>(() => {
    const route = this.forRoute();
    return route ? this.busService.detoursUrl(route, this.forDirection()) : undefined;
  }, { everyMs: DETOURS_EVERY_MS });

  // Alerts are a side channel: a failed or malformed fetch shows no banner and never touches arrivals.
  private readonly routeAlerts = computed<ServiceAlert[]>(() => {
    if (!this.alertsResource.hasValue()) {
      return [];
    }
    try {
      return normalizeAlerts(this.alertsResource.value()!);
    } catch {
      return [];
    }
  });

  private readonly inForceDetours = computed(() => {
    if (!this.detoursResource.hasValue()) {
      return [];
    }
    try {
      return activeDetours(this.detoursResource.value()!, this.forRoute(), this.forDirection(), new Date(this.clock.now()));
    } catch {
      return [];
    }
  });
  private readonly hasDetours = computed(() => this.inForceDetours().length > 0);

  // Only while a detour is in force: the direction's live stop list, whose dtrrem / dtradd say which
  // stops each detour skips or adds, and the route's name for the headline.
  private readonly detourStopsResource = this.feed.watch<BustimeResponse>(() =>
    this.hasDetours() ? this.busService.stopsUrl(this.forRoute(), this.forDirection()) : undefined,
  { everyMs: Infinity });
  private readonly routeNameResource = rxResource({
    params: () => this.hasDetours() ? this.forRoute() : undefined,
    stream: ({ params: route }) => this.busService.routes().pipe(
      map(response => response.routes?.find(r => r.rt === route)?.rtnm ?? ''))
  });

  // Live detours from Bus Tracker join the route's alerts, unless an alert already describes them.
  // Like alerts, a failed fetch just shows none, and a missing stop list or name just says less.
  private readonly detours = computed<ServiceAlert[]>(() => {
    const inForce = this.inForceDetours();
    if (!inForce.length) {
      return [];
    }
    try {
      const stops = this.detourStopsResource.value()?.stops;
      const routeName = this.routeNameResource.hasValue() ? this.routeNameResource.value() : undefined;
      return detourAlerts(inForce, this.forRoute(), this.routeAlerts(), {
        routeName,
        direction: this.forDirection(),
        stops,
        stopId: String(this.forStopId())
      });
    } catch {
      return [];
    }
  });

  alerts = computed<ServiceAlert[]>(() => sortBySeverity([...this.routeAlerts(), ...this.detours()]));

  vehicles = computed<BusArrivalDisplay[] | null>(() => {
    const response = this.arrivals();
    if (!response || response.error || !response.prd) {
      return null;
    }
    const answeredAt = this.answer.receivedAt();
    const receivedAt = Number.isFinite(answeredAt) ? answeredAt : Date.now();
    const now = this.clock.now();
    const destination = this.destination();
    const atDestination = this.destinationPrds();
    // CTA's invalidated trips are dropped and canceled buses listed after the ones still coming.
    return forRiders(response.prd.filter(p => p.vid))
      .map(p => {
        const times = busArrivalTimes(p, receivedAt, now);
        const there = destination ? matchBusDestination(p, atDestination) : undefined;
        const reaches = there && busDestinationEta(p, times.arrivalEpochMs, there, shortStationName(destination!.name), receivedAt);
        return {
          ...p,
          ...times,
          // dstp is linear feet remaining along the route pattern, straight from the API.
          distance: formatDistance(p.dstp),
          change: busChange(p),
          ...(reaches && { destination: reaches })
        };
      });
  });

  /**
   * The Stacked layout's panels: the Headway look, one per route and direction. A bus has no line
   * colour, so the ticks and code chip take the artwork's paint, with the wall as their ink.
   */
  private readonly liveGroups = computed(() =>
    busHeadwayGroups(this.vehicles() ?? [], this.forStopId(), this.paint(), this.room().wall));
  headwayGroups = computed(() => this.withTimetable(withSwings(this.liveGroups(),
    this.etaSwing.baselines(), this.swingStopKey(), this.prefs.etaSwingMinutes())));

  // Each live bus's arrival time here, noted on every answer, so one whose time has moved a lot
  // since it was first shown gets a "+4" beside its clock time.
  private readonly etaSwing = inject(EtaSwingService);
  private readonly swingStopKey = computed(() => `bus:${this.forStopId()}`);
  private readonly noteSwings = effect(() => {
    const arrivals = this.liveGroups().flatMap(group => [...group.arrivals, ...group.canceled]);
    if (this.vehicles()) {
      const stopKey = this.swingStopKey();
      untracked(() => this.etaSwing.observe(stopKey, arrivals, this.clock.now()));
    }
  });

  /** The routes at this stop, in one stable list, so the timetable's address only changes with them. */
  private readonly timetableRoutes = computed(() => [...new Set([
    this.forRoute(),
    ...(this.vehicles() ?? []).map(vehicle => vehicle.rt)
  ].filter(Boolean))].sort().join(','));

  // CTA's timetable for this stop: how often each way runs and the last one tonight. A side channel
  // like alerts: a failed fetch only leaves the panels without that line.
  private readonly timetableResource = this.feed.watch<TimetableResponse>(() =>
    timetableStopUrl(environment.ctaBaseURL, this.timetableRoutes().split(','), this.forStopId()),
  { everyMs: TIMETABLE_EVERY_MS });

  // When each listed bus is scheduled here, for "6 min behind schedule". Held between answers so a
  // new list of buses never blanks the notes while it loads.
  private readonly lateUrl = computed(() => timetableLateUrl(environment.ctaBaseURL,
    this.timetableRoutes().split(','), this.forStopId(),
    (this.vehicles() ?? []).filter(vehicle => !isCanceled(vehicle))
      .map(vehicle => ({ trip: busTripKey(vehicle), at: Math.round(vehicle.arrivalEpochMs / 60_000) * 60_000 }))));
  private readonly lateResource = this.feed.watch<TimetableResponse>(() => this.lateUrl(), { everyMs: Infinity });
  private readonly scheduledAt = signal(new Map<string, number>());

  private withTimetable(groups: HeadwayPanelGroup[]): HeadwayPanelGroup[] {
    const stop = this.timetableResource.value();
    const scheduled = this.scheduledAt();
    const now = this.clock.now();
    return withTimetable(groups,
      group => {
        const [route, ...dir] = group.key.split('_');
        return serviceLine(busWayFor(stop, route, dir.join('_')), now, 'bus');
      },
      arrival => scheduleNote(arrival.arrivalEpochMs, arrival.trip ? scheduled.get(arrival.trip) : undefined));
  }

  /**
   * Bus Tracker answered and nothing is live at this stop: no bus is being tracked toward it yet.
   * Only then is the timetable asked for, never alongside live arrivals.
   */
  private readonly nothingLive = computed(() =>
    !!this.arrivals() && !this.answer.error() && !this.vehicles()?.length);

  // A side channel like alerts: a failed fetch or an unknown stop shows no schedule and leaves the
  // screen as it was, with CTA's own message.
  private readonly scheduleResource = this.feed.watch<BusScheduleResponse>(() => {
    const stopId = this.forStopId();
    return stopId && this.nothingLive() ? this.busService.scheduleUrl(stopId) : undefined;
  });

  private readonly scheduled = computed(() => {
    if (!this.nothingLive() || !this.scheduleResource.hasValue()) {
      return [];
    }
    try {
      return upcomingDepartures(this.scheduleResource.value()!, this.clock.now());
    } catch {
      return [];
    }
  });

  /** The timetable's panels, drawn in pencil, when nothing is live; null otherwise. */
  scheduledGroups = computed(() => {
    const departures = this.scheduled();
    return departures.length
      ? this.withTimetable(scheduledHeadwayGroups(departures, this.clock.now(), this.paint(), this.room().wall))
      : null;
  });

  /** The soonest bus that is still coming; the art plate is scaled to this wait. */
  nextArrival = computed(() => soonestArrival((this.vehicles() ?? [])
    .filter(vehicle => !isCanceled(vehicle))
    .map(vehicle => ({ countdown: vehicle.prdctdn, destination: vehicle.des }))));

  error = computed<Error[] | null>(() => {
    if (this.answer.error()) {
      return [{ stpid: '', msg: 'Network error' }];
    }
    return this.arrivals()?.error ?? null;
  });

  isInitialLoading = computed(() => this.answer.status() === 'loading');
  refreshing = computed(() => this.answer.isLoading());
  canRefresh = computed(() => this.forStopId() > 0);
  lastRefreshed = signal<Date | null>(null);

  isFavorite = signal(true);
  favorited = signal(false);
  favoriteStop = computed<Favorite>(() => ({
    route: this.forRoute(),
    stopId: this.forStopId(),
    stopName: this.forStopName(),
    direction: this.forDirection()
  }));

  constructor() {
    // The wall is painted on <html>, so it runs under the status bar and Safari's toolbar too.
    // Safari fills those strips with the flat background colour, so that is the wall as seen
    // through its plaster, and the paint itself goes under the plaster as an image layer.
    effect(() => {
      const { wallSeen, texture, repeat } = this.room();
      this.theme.pageGround.set({ colour: wallSeen, texture, repeat });
    });
    this.destroyRef.onDestroy(() => this.theme.pageGround.set(null));

    // Refresh timestamp + haptic feedback on each new answer. The time is when it landed, which
    // for an answer another screen asked for is earlier than when this screen opened.
    effect(() => {
      const at = this.answer.receivedAt();
      if (this.answer.status() === 'resolved' && Number.isFinite(at) && at !== untracked(this.lastRefreshed)?.getTime()) {
        this.lastRefreshed.set(new Date(at));
        if (typeof navigator.vibrate !== 'undefined') {
          navigator.vibrate(5);
        }
      }
    });

    // Keep the favorite flag in sync with the current stop. Runs on every stop change, so it also
    // clears the last stop's destination, or restores the one saved on this favorite.
    effect(() => {
      const stop = this.favoriteStop();
      this.favoritesService.findFavorite(stop)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(favorite => {
          this.isFavorite.set(!!favorite);
          this.destinationId.set(favorite?.destStationId ?? null);
        });
    });

    effect(() => {
      if (this.lateResource.hasValue()) {
        this.scheduledAt.set(scheduledTimes(this.lateResource.value()!));
      }
    });
  }

  getArrivals(): void {
    // A manual refresh says the rider is actually waiting at this stop, which dwell time alone
    // doesn't distinguish from a screen left open in a pocket.
    this.tracker.noteRefresh();
    // Everything else on the screen refreshes on its own through the live feed.
    this.answer.reload();
    this.alertsResource.reload();
    this.detoursResource.reload();
    this.scheduleResource.reload();
  }

  setDestination(id: string | null): void {
    const destinationId = id || null;
    this.destinationId.set(destinationId);
    if (this.isFavorite()) {
      this.favoritesService.setDestination(this.favoriteStop(), destinationId);
    }
  }

  addToFavorite(): void {
    // A destination picked before favoriting is kept with the new favorite.
    const destination = this.destination();
    const stop = destination ? { ...this.favoriteStop(), destStationId: destination.id } : this.favoriteStop();
    this.favoritesService.addToFavorites(stop)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((wasAdded: boolean) => {
        this.favorited.set(wasAdded);
        setTimeout(() => {
          this.isFavorite.set(wasAdded);
        }, 300);
      });
  }
}

/** The stop an arrivals address asks for first: the one the screen is open at. */
function firstStop(url: string): string {
  return /[?&]stopId=([^,&]*)/.exec(url)?.[1] ?? url;
}
