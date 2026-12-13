import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, untracked, DestroyRef } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { LiveFeedService } from '../services/live-feed/live-feed.service';
import { ActivatedRoute } from '@angular/router';
import { DatePipe } from '@angular/common';
import { TrainService } from '../services/train.service';
import { TrainApiResponse, TRAIN_LINE_CSS_MAP, TRAIN_LINE_TEXT_COLOR_MAP, TRAIN_ROUTE_ID_TO_LINE_NAME } from '../trainResponse';
import { FavoritesService } from '../services/favorites.service';
import { ClockService } from '../services/clock.service';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { parseTrainTime, formatClockTime, countdownLabel } from '../services/arrival-time';
import { trainDistanceLabel } from '../services/distance';
import { Favorite } from '../services/Favorite';
import { StopViewTrackerService } from '../services/prediction/stop-view-tracker.service';
import { ArrivalGroup, TrainArrivalDisplay, groupTrainArrivals } from './train-arrival-groups';
import { destinationStations, matchDestinationArrival, shortStationName } from './destination-eta';
import { TrainArrivalColumnsComponent } from './columns/train-arrival-columns.component';
import { ApproachComponent } from './approach/approach.component';
import { StackedHeadwayComponent } from '../stacked-headway/stacked-headway.component';
import { trainHeadwayGroups, usualDestination, withSwings, withTimetable } from '../stacked-headway/stacked-headway';
import { EtaSwingService } from '../services/eta-swing.service';
import {
  TimetableResponse, minutesAlong, serviceLine, timetableAlongUrl,
  timetableStopUrl, trainWayFor
} from '../services/timetable';
import { environment } from '../../environments/environment';
import { isSideBySide } from '../services/arrivals-layout';
import { AlertsService } from '../services/alerts.service';
import {
  CtaAlertsResponse, ServiceAlert, alertsForTrainStation, normalizeAlerts, sortBySeverity
} from '../services/alerts/alert-model';
import { AlertsBannerComponent } from '../alerts-banner/alerts-banner.component';
import { ArtService } from '../services/art.service';
import { artworkByline } from '../services/art/art-catalog';
import { LINE_COLOURS, linePaint } from '../services/art/art-paint';
import { galleryGround } from '../services/art/gallery-ground';
import { soonestArrival } from '../services/art/art-moment';
import { ThemeService } from '../services/theme.service';
import { AmbientService } from '../services/ambient.service';
import { ArtPlateComponent } from '../art-plate/art-plate.component';
import { DestinationPickerComponent } from '../destination-picker/destination-picker.component';

/** How often the side channels are asked; arrivals themselves are every 30 s. */
const ALERTS_EVERY_MS = 90_000; // the alerts Worker keeps CTA's answer this long
const TIMETABLE_EVERY_MS = 10 * 60_000; // the timetable's line moves with the hour, not the minute

@Component({
  selector: 'app-train-arrivals',
  templateUrl: './train-arrivals.component.html',
  styleUrls: ['../arrivals-gallery.css', './train-arrivals.component.css'],
  // The room is bound here and drawn in arrivals-gallery.css: the wall is the app's own background
  // with its ground in the line's colour (see room), the linen is generated per stop, and the
  // line's colour at full strength is only ever paint, moved as far as contrast needs. --line stays for anything that wants it raw.
  host: {
    '[style.--line]': 'lineColor()',
    '[style.--paint]': 'paint()',
    '[style.--wall]': 'room().wall',
    '[style.--plaster]': 'ground().plaster',
    '[style.--linen]': 'ground().linen',
    '[style.--title-mark]': 'ground().titleMark'
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TrainArrivalColumnsComponent, ApproachComponent, StackedHeadwayComponent, AlertsBannerComponent, ArtPlateComponent, DestinationPickerComponent]
})
export class TrainArrivalsComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly trainService = inject(TrainService);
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
  routeId = computed(() => this.routeParams().get('routeId') ?? '');
  stationId = computed(() => this.routeParams().get('stationId') ?? '');
  stationName = computed(() => this.routeParams().get('stationName') ?? '');
  lineName = computed(() => TRAIN_ROUTE_ID_TO_LINE_NAME[this.routeId()] ?? '');
  lineColor = computed(() => this.lineColorFor(this.routeId()) || null);

  /** Today's piece for this station: a place match, or one from the line's own colour. */
  art = computed(() => this.artService.pick({ kind: 'train', line: this.routeId(), stopId: this.stationId() }));
  /** "Water Lilies" and "Claude Monet, 1906", for the line under the picture. */
  artCredit = computed(() => {
    const work = this.art()?.work;
    return work ? { title: work.title, byline: artworkByline(work) } : null;
  });
  /** Long names are set smaller, so they do not run to five lines beside the picture. */
  longName = computed(() => this.stationName().length > 20);

  ground = computed(() => galleryGround(this.stationId(), this.art()?.work, this.theme.resolvedTheme()));
  /**
   * The room: the app's own background (the month's pattern, the day's light, the plaster) with the
   * ground in the line's colour. With both background switches off it is the artwork's wall.
   */
  room = computed(() => {
    const page = this.ambient.linePage(LINE_COLOURS[this.routeId()]);
    if (page) {
      return { wall: page.ground, wallSeen: page.colour, texture: page.texture, repeat: page.repeat };
    }
    const { wall, wallSeen, plaster } = this.ground();
    return { wall, wallSeen, texture: `${plaster}, linear-gradient(${wall}, ${wall})`, repeat: 'repeat' };
  });
  paint = computed(() => linePaint(this.routeId(), this.theme.resolvedTheme()));

  /**
   * The rider's pick. Favorites restore and save it; any other stop keeps it only for the visit.
   * Read through `destination`, which drops a stored id that is no longer on this line.
   */
  private readonly destinationId = signal<string | null>(null);

  // Every 30 s through the live feed, shared with any other screen asking the same stations (a trip
  // riding from here to the destination). Picking a destination keeps the trains on screen while
  // the first answer with it loads.
  private readonly arrivalsResource = this.feed.watch<TrainApiResponse>(() => {
    const stationId = this.stationId();
    return stationId ? this.trainService.arrivalsUrl(stationId, this.destination()?.id) : undefined;
  }, { hold: (previous, next) => firstStation(previous) === firstStation(next) });

  // By line rather than station: CTA cannot filter on both, and a station query would miss
  // line-wide alerts. alertsForTrainStation drops other stations' alerts on the line.
  private readonly alertsResource = this.feed.watch<CtaAlertsResponse>(() => {
    const routeId = this.routeId();
    return routeId ? this.alertsService.routeAlertsUrl(routeId) : undefined;
  }, { everyMs: ALERTS_EVERY_MS });

  // Alerts are a side channel: a failed or malformed fetch shows no banner and never touches arrivals.
  alerts = computed<ServiceAlert[]>(() => {
    if (!this.alertsResource.hasValue()) {
      return [];
    }
    try {
      const alerts = normalizeAlerts(this.alertsResource.value()!);
      return sortBySeverity(alertsForTrainStation(alerts, this.routeId(), this.stationId()));
    } catch {
      return [];
    }
  });

  // The train API reports no distance, so it is computed against the station's coordinates.
  // Resolves synchronously from the 'traindata' localStorage cache in the normal flow; a cold
  // deep-link fetches it and the distances fill in when it lands.
  private readonly comprehensiveData = toSignal(this.trainService.getComprehensiveData(),
    { initialValue: null });
  private readonly station = computed(() =>
    this.comprehensiveData()?.stations?.[this.stationId()] ?? null);

  // Minutes from this station to each later one, by CTA's timetable, shown beside the picker's stations.
  private readonly alongResource = this.feed.watch<TimetableResponse>(() =>
    this.stationId() ? timetableAlongUrl(environment.ctaBaseURL, this.routeId(), this.stationId()) : undefined,
  { everyMs: Infinity });

  destinationOptions = computed(() => {
    const options = destinationStations(this.comprehensiveData(), this.routeId(), this.stationId());
    const minutes = minutesAlong(this.alongResource.value(), this.routeId());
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

  private readonly processed = computed<{ groups: ArrivalGroup[] | null; error: string | undefined }>(() => {
    const response = this.arrivalsResource.value();
    if (!response) {
      return { groups: null, error: this.arrivalsResource.error() ? 'Network error' : undefined };
    }
    if (response.ctatt.errCd !== '0' && response.ctatt.errNm) {
      return { groups: null, error: response.ctatt.errNm };
    }
    if (response.ctatt.eta && response.ctatt.eta.length > 0) {
      // With a destination the response holds both stations; only this one's trains are listed.
      const filtered = response.ctatt.eta.filter(eta =>
        eta.rt === this.routeId() && eta.staId === this.stationId());
      const destination = this.destination();
      const destinationEtas = destination
        ? response.ctatt.eta.filter(eta => eta.staId === destination.id)
        : [];
      if (filtered.length === 0) {
        return { groups: null, error: 'No arrivals found' };
      }
      // Anchor each prediction to a real instant on this device's clock, then let it decay
      // against the ticking clock rather than freezing at the API's snapshot.
      const answeredAt = this.arrivalsResource.receivedAt();
      const receivedAt = Number.isFinite(answeredAt) ? answeredAt : Date.now();
      const now = this.clock.now();
      const responseTime = parseTrainTime(response.ctatt.tmst);
      const station = this.station();

      const displays: TrainArrivalDisplay[] = filtered.map(eta => {
        const arrivalTime = parseTrainTime(eta.arrT);
        // tmst is the response-level "as of"; prdt is the per-prediction fallback.
        const apiNow = isNaN(responseTime) ? parseTrainTime(eta.prdt) : responseTime;
        const arrivalEpochMs = receivedAt + (arrivalTime - apiNow);
        const countdown = eta.isApp === '1' ? 'DUE' : countdownLabel(arrivalEpochMs - now);
        const lineColor = this.lineColorFor(eta.rt) || this.lineColorFor(this.routeId());
        const atDestination = destination && matchDestinationArrival(eta, destinationEtas);
        const destinationTime = atDestination ? parseTrainTime(atDestination.arrT) : NaN;
        return {
          ...eta,
          // isFlt: Train Tracker found a fault and fell back to the timetable for this run, so it
          // is shown like any scheduled-only train (in pencil, "scheduled") in every layout.
          isSch: eta.isFlt === '1' ? '1' : eta.isSch,
          countdown,
          arrivalEpochMs,
          apiArrivalTime: formatClockTime(arrivalTime),
          distance: trainDistanceLabel(station, eta.lat, eta.lon),
          lineColor,
          ...(destination && !isNaN(destinationTime) && {
            destination: {
              name: shortStationName(destination.name),
              epochMs: receivedAt + (destinationTime - apiNow),
              rideMinutes: Math.round((destinationTime - arrivalTime) / 60_000)
            }
          })
        };
      });

      // Read inside the callback so flipping the setting re-orders the groups live: the column and
      // approach layouts need a direction on the same side at every station. Stacked re-orders
      // its panels itself (destination first, then trDr; see stackedTrainOrder). The swap is per line, so it holds at every station on this line and no other.
      const order = isSideBySide(this.prefs.arrivalsLayout()) ? 'direction' : 'label';
      const swapped = order === 'direction' && this.prefs.isLineSwapped(this.routeId());
      return { groups: groupTrainArrivals(displays, order, swapped), error: undefined };
    }
    return { groups: null, error: 'No arrivals found' };
  });

  arrivalGroups = computed(() => this.processed().groups);
  /** The Stacked layout's panels: the Headway look, one direction above the other. */
  private readonly liveGroups = computed(() => trainHeadwayGroups(this.arrivalGroups() ?? [], this.stationId(),
    rt => TRAIN_LINE_TEXT_COLOR_MAP[rt] ?? '#FFFFFF'));

  // Each live train's arrival time here, noted on every answer, so one whose time has moved a lot
  // since it was first shown gets a "+4" beside its clock time.
  private readonly etaSwing = inject(EtaSwingService);
  private readonly swingStopKey = computed(() => `train:${this.stationId()}`);
  private readonly noteSwings = effect(() => {
    const arrivals = this.liveGroups().flatMap(group => group.arrivals);
    if (this.arrivalGroups()) {
      const stopKey = this.swingStopKey();
      untracked(() => this.etaSwing.observe(stopKey, arrivals, this.clock.now()));
    }
  });

  headwayGroups = computed(() => {
    const groups = withSwings(this.liveGroups(), this.etaSwing.baselines(), this.swingStopKey(),
      this.prefs.etaSwingMinutes());
    const stop = this.timetableResource.value();
    const now = this.clock.now();
    // No lateness for trains: Train Tracker's runs are not the timetable's trip numbers, and a
    // train carries no scheduled start to match on.
    return withTimetable(groups,
      group => serviceLine(trainWayFor(stop, this.routeId(),
        usualDestination(group.label, group.arrivals), group.arrivals.map(arrival => arrival.destNm)), now, 'train'),
      () => null);
  });

  // CTA's timetable for this station: how often each way runs and the last train tonight. A side
  // channel like alerts: a failed fetch only leaves the panels without that line.
  private readonly timetableResource = this.feed.watch<TimetableResponse>(() =>
    timetableStopUrl(environment.ctaBaseURL, [this.routeId()], this.stationId()),
  { everyMs: TIMETABLE_EVERY_MS });
  /** The soonest train in either direction; the art plate is scaled to this wait. */
  nextArrival = computed(() => soonestArrival((this.arrivalGroups() ?? []).flatMap(group =>
    group.arrivals.map(arrival => ({ countdown: arrival.countdown, destination: arrival.destNm })))));
  errorMsg = computed(() => this.processed().error);

  /** Only two sides can trade places; a single direction already spans the full width. */
  canSwap = computed(() =>
    isSideBySide(this.prefs.arrivalsLayout()) && this.arrivalGroups()?.length === 2);
  isSwapped = computed(() => this.prefs.isLineSwapped(this.routeId()));

  isInitialLoading = computed(() => this.arrivalsResource.status() === 'loading');
  refreshing = computed(() => this.arrivalsResource.isLoading());
  canRefresh = computed(() => this.stationId() !== '');
  lastRefreshed = signal<Date | null>(null);

  isFavorite = signal(true);
  favorited = signal(false);
  favoriteStop = computed<Favorite>(() => ({
    route: this.routeId(),
    stopId: +this.stationId(),
    stopName: this.stationName(),
    direction: '',
    type: 'train'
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

    // Refresh timestamp + haptic feedback on each new answer, timed from when it landed.
    effect(() => {
      const at = this.arrivalsResource.receivedAt();
      if (this.arrivalsResource.status() === 'resolved' && Number.isFinite(at) && at !== untracked(this.lastRefreshed)?.getTime()) {
        this.lastRefreshed.set(new Date(at));
        if (typeof navigator.vibrate !== 'undefined') {
          navigator.vibrate(5);
        }
      }
    });

    // Runs on every station change, so it also clears the last station's destination.
    effect(() => {
      const stop = this.favoriteStop();
      this.favoritesService.findFavorite(stop)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(favorite => {
          this.isFavorite.set(!!favorite);
          this.destinationId.set(favorite?.destStationId ?? null);
        });
    });
  }

  getArrivals(): void {
    // A manual refresh says the rider is actually waiting at this stop, which dwell time alone
    // doesn't distinguish from a screen left open in a pocket.
    this.tracker.noteRefresh();
    // Everything else on the screen refreshes on its own through the live feed.
    this.arrivalsResource.reload();
    this.alertsResource.reload();
  }

  swapColumns(): void {
    this.prefs.toggleLineSwapped(this.routeId());
  }

  setDestination(id: string | null): void {
    const destinationId = id || null;
    this.destinationId.set(destinationId);
    if (this.isFavorite()) {
      this.favoritesService.setDestination(this.favoriteStop(), destinationId);
    }
  }

  private lineColorFor(rt: string): string {
    const cssVar = TRAIN_LINE_CSS_MAP[rt];
    return cssVar ? `var(${cssVar})` : '';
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

/** The station an arrivals address asks for first: the one the screen is open at. */
function firstStation(url: string): string {
  return /[?&]stopId=([^,&]*)/.exec(url)?.[1] ?? url;
}
