import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { httpResource } from '@angular/common/http';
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
import { trainHeadwayGroups, usualDestination, withTimetable } from '../stacked-headway/stacked-headway';
import {
  TimetableResponse, minutesAlong, scheduleNote, scheduledTimes, serviceLine, timetableAlongUrl,
  timetableLateUrl, timetableStopUrl, trainWayFor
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

  readonly skeletonCards = [0, 1, 2];
  private readonly refreshInterval = 30 * 1000;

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

  private readonly arrivalsResource = httpResource<TrainApiResponse>(() => {
    const stationId = this.stationId();
    return stationId ? this.trainService.arrivalsUrl(stationId, this.destination()?.id) : undefined;
  });

  // By line rather than station: CTA cannot filter on both, and a station query would miss
  // line-wide alerts. alertsForTrainStation drops other stations' alerts on the line.
  private readonly alertsResource = httpResource<CtaAlertsResponse>(() => {
    const routeId = this.routeId();
    return routeId ? this.alertsService.routeAlertsUrl(routeId) : undefined;
  });

  // Alerts are a side channel: a failed or malformed fetch shows no banner and never touches arrivals.
  alerts = computed<ServiceAlert[]>(() => {
    if (!this.alertsResource.hasValue()) {
      return [];
    }
    try {
      const alerts = normalizeAlerts(this.alertsResource.value());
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
  private readonly alongResource = httpResource<TimetableResponse>(() =>
    this.stationId() ? timetableAlongUrl(environment.ctaBaseURL, this.routeId(), this.stationId()) : undefined);

  destinationOptions = computed(() => {
    const options = destinationStations(this.comprehensiveData(), this.routeId(), this.stationId());
    const minutes = minutesAlong(this.alongResource.hasValue() ? this.alongResource.value() : undefined, this.routeId());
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
    const response = this.arrivalsResource.hasValue() ? this.arrivalsResource.value() : undefined;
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
      const receivedAt = this.lastRefreshed()?.getTime() ?? Date.now();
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
  headwayGroups = computed(() => {
    const groups = trainHeadwayGroups(this.arrivalGroups() ?? [], this.stationId(),
      rt => TRAIN_LINE_TEXT_COLOR_MAP[rt] ?? '#FFFFFF');
    const stop = this.timetableResource.hasValue() ? this.timetableResource.value() : undefined;
    const scheduled = this.scheduledAt();
    const now = this.clock.now();
    return withTimetable(groups,
      group => serviceLine(trainWayFor(stop, this.routeId(),
        usualDestination(group.label, group.arrivals), group.arrivals.map(arrival => arrival.destNm)), now, 'train'),
      arrival => scheduleNote(arrival.arrivalEpochMs, arrival.trip ? scheduled.get(arrival.trip) : undefined));
  });

  // CTA's timetable for this station: how often each way runs and the last train tonight. A side
  // channel like alerts: a failed fetch only leaves the panels without that line.
  private readonly timetableResource = httpResource<TimetableResponse>(() =>
    timetableStopUrl(environment.ctaBaseURL, [this.routeId()], this.stationId()));

  // When each listed run is scheduled here, for "6 min behind schedule". Held between answers so a
  // new list of trains never blanks the notes while it loads.
  private readonly lateUrl = computed(() => timetableLateUrl(environment.ctaBaseURL, [this.routeId()],
    this.stationId(), (this.arrivalGroups() ?? []).flatMap(group => group.arrivals)
      .filter(arrival => arrival.isSch !== '1')
      .map(arrival => ({ trip: arrival.rn, at: Math.round(arrival.arrivalEpochMs / 60_000) * 60_000 }))));
  private readonly lateResource = httpResource<TimetableResponse>(() => this.lateUrl());
  private readonly scheduledAt = signal(new Map<string, number>());
  private reloads = 0;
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

    effect(() => {
      if (this.arrivalsResource.status() === 'resolved') {
        this.lastRefreshed.set(new Date());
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

    effect(() => {
      if (this.lateResource.hasValue()) {
        this.scheduledAt.set(scheduledTimes(this.lateResource.value()));
      }
    });

    const intervalId = setInterval(() => this.reload(), this.refreshInterval);
    this.destroyRef.onDestroy(() => clearInterval(intervalId));
  }

  getArrivals(): void {
    // A manual refresh says the rider is actually waiting at this stop, which dwell time alone
    // doesn't distinguish from a screen left open in a pocket.
    this.tracker.noteRefresh();
    this.reload();
  }

  private reload(): void {
    this.arrivalsResource.reload();
    this.alertsResource.reload();
    // The timetable's line moves with the hour, not the minute: every ten minutes.
    if (++this.reloads % 20 === 0) {
      this.timetableResource.reload();
    }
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
