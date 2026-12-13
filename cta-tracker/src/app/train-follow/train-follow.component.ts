import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TrainService } from '../services/train.service';
import { LiveFeedService } from '../services/live-feed/live-feed.service';
import { ClockService } from '../services/clock.service';
import { DisplayPreferencesService } from '../services/display-preferences.service';
import { parseTrainTime, formatClockTime, countdownLabel } from '../services/arrival-time';
import { trainDistanceLabel } from '../services/distance';
import { trainStationCommands } from '../services/follow-stop-link';
import { TrainApiResponse, TrainEta, TRAIN_LINE_CSS_MAP } from '../trainResponse';
import { TimeuntilPipe } from '../timeuntil.pipe';
import { FollowDestination, FollowDestinationComponent } from '../follow-destination/follow-destination.component';
import { DestinationOption } from '../services/destination-search';
import { destinationState, notFoundWords, stopsAhead } from '../services/follow-number';

interface TrainStopDisplay extends TrainEta {
  countdown: string;
  apiArrivalTime: string;
  distance: string;
  arrivalEpochMs: number;
}

@Component({
  selector: 'app-train-follow',
  templateUrl: './train-follow.component.html',
  styleUrls: ['./train-follow.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TimeuntilPipe, RouterLink, FollowDestinationComponent]
})
export class TrainFollowComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly trainService = inject(TrainService);
  private readonly clock = inject(ClockService);
  protected readonly prefs = inject(DisplayPreferencesService);
  private readonly feed = inject(LiveFeedService);

  readonly placeholderRows = [0, 1, 2, 3];

  private readonly routeParams = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  private readonly queryParams = toSignal(this.activatedRoute.queryParamMap,
    { initialValue: this.activatedRoute.snapshot.queryParamMap });
  runNumber = computed(() => this.routeParams().get('runNumber') ?? '');
  fromStationId = computed(() => this.queryParams().get('from') ?? '');
  private readonly routeCode = computed(() => this.queryParams().get('rt') ?? '');
  /** The station picked as the destination, kept in the address so a reload keeps it. */
  destinationId = computed(() => this.queryParams().get('to') ?? '');

  // Every 30 s through the live feed, shared with a trip riding this train and its pill.
  private readonly followResource = this.feed.watch<TrainApiResponse>(() => {
    const run = this.runNumber();
    return run ? this.trainService.followUrl(run) : undefined;
  });

  private readonly response = computed(() => this.followResource.value());

  // Station coordinates for the computed distances; see the note in train-arrivals.
  private readonly comprehensiveData = toSignal(this.trainService.getComprehensiveData(),
    { initialValue: null });
  private readonly stations = computed(() => this.comprehensiveData()?.stations ?? {});

  predictions = computed<TrainStopDisplay[] | null>(() => {
    const response = this.response();
    if (!response || (response.ctatt.errCd !== '0' && response.ctatt.errNm)) {
      return null;
    }
    const etas = response.ctatt.eta;
    if (!etas || etas.length === 0) {
      return null;
    }
    const answeredAt = this.followResource.receivedAt();
    const receivedAt = Number.isFinite(answeredAt) ? answeredAt : Date.now();
    const now = this.clock.now();
    const responseTime = parseTrainTime(response.ctatt.tmst);
    // The follow endpoint omits lat/lon from each eta and reports the train's position once at
    // the top level, so the position is fixed here and the station varies per row — the mirror
    // image of the arrivals screen.
    const position = response.ctatt.position;
    const stations = this.stations();

    return etas.map(eta => {
      const arrivalTime = parseTrainTime(eta.arrT);
      // tmst is the response-level "as of"; prdt is the per-prediction fallback.
      const apiNow = isNaN(responseTime) ? parseTrainTime(eta.prdt) : responseTime;
      const arrivalEpochMs = receivedAt + (arrivalTime - apiNow);
      return {
        ...eta,
        countdown: eta.isApp === '1' ? 'DUE' : countdownLabel(arrivalEpochMs - now),
        apiArrivalTime: formatClockTime(arrivalTime),
        distance: trainDistanceLabel(stations[eta.staId], position?.lat, position?.lon),
        arrivalEpochMs
      };
    });
  });

  // ── Destination: one of the stations the train still has to reach ──

  /** Train Tracker times a train all the way to its terminal, so its list is every station ahead. */
  private readonly stationsAhead = computed(() =>
    stopsAhead((this.predictions() ?? []).map(eta => ({ id: eta.staId, name: eta.staNm })), []));

  destinationOptions = computed<DestinationOption[]>(() => {
    const predictions = this.predictions() ?? [];
    return this.stationsAhead().map(station => {
      const row = predictions.find(eta => eta.staId === station.id);
      return { ...station, detail: row ? formatClockTime(row.arrivalEpochMs) : undefined };
    });
  });

  destination = computed<FollowDestination | null>(() => {
    const id = this.destinationId();
    if (!id) {
      return null;
    }
    const predictions = this.predictions() ?? [];
    const state = destinationState(id, predictions.map(eta => eta.staId), [], true);
    const row = state.kind === 'timed' ? predictions[state.index] : undefined;
    const name = row?.staNm || this.stations()[id]?.name || 'your station';
    return { name, state, countdown: row?.countdown, clock: row ? formatClockTime(row.arrivalEpochMs) : undefined };
  });

  /** Keeps the pick in the address (replacing this entry, so Back still leaves the screen). */
  pickDestination(id: string | null): void {
    this.router.navigate([], {
      relativeTo: this.activatedRoute,
      queryParams: { to: id || null },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  routeName = computed(() => this.response()?.ctatt.eta?.[0]?.rt ?? '');
  /** Where the train is running to, its terminal. */
  routeDestination = computed(() => this.response()?.ctatt.eta?.[0]?.destNm ?? '');

  lineColor = computed(() => {
    const fromQuery = this.lineColorFor(this.routeCode());
    if (fromQuery) {
      return fromQuery;
    }
    const rt = this.response()?.ctatt.eta?.[0]?.rt;
    return rt ? this.lineColorFor(rt) : '';
  });

  errorMsg = computed<string | undefined>(() => {
    if (this.followResource.error()) {
      return 'Network error';
    }
    const response = this.response();
    if (!response) {
      return undefined;
    }
    if (response.ctatt.errCd === '501') {
      // "No trains with runnumber 5412 were found": say where the right number is.
      return notFoundWords('train', this.runNumber());
    }
    if (response.ctatt.errCd !== '0' && response.ctatt.errNm) {
      return response.ctatt.errNm;
    }
    const etas = response.ctatt.eta;
    if (!etas || etas.length === 0) {
      return 'No predictions found';
    }
    return undefined;
  });

  refreshing = computed(() => this.followResource.isLoading());
  canRefresh = computed(() => this.runNumber() !== '');
  lastRefreshed = signal<Date | null>(null);

  constructor() {
    // Refresh timestamp + haptic feedback on each new answer, timed from when it landed.
    effect(() => {
      const at = this.followResource.receivedAt();
      if (this.followResource.status() === 'resolved' && Number.isFinite(at) && at !== untracked(this.lastRefreshed)?.getTime()) {
        this.lastRefreshed.set(new Date(at));
        if (typeof navigator.vibrate !== 'undefined') {
          navigator.vibrate(5);
        }
      }
    });
  }

  /** Where tapping a station row goes: that station's arrivals on this train's line. */
  protected stopCommands(prediction: TrainEta): string[] | null {
    return trainStationCommands(prediction, this.routeCode());
  }

  getFollowData(): void {
    this.followResource.reload();
  }

  private lineColorFor(rt: string): string {
    const cssVar = TRAIN_LINE_CSS_MAP[rt];
    return cssVar ? `var(${cssVar})` : '';
  }
}
