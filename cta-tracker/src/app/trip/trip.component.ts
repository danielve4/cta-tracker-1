import { Component, ChangeDetectionStrategy, signal, computed, effect, inject, DestroyRef, afterNextRender } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { httpResource } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BusService } from '../services/bus.service';
import { TrainService } from '../services/train.service';
import { ClockService } from '../services/clock.service';
import { FavoritesService } from '../services/favorites.service';
import { OngoingTripService } from '../services/ongoing-trip.service';
import { formatClockTime } from '../services/arrival-time';
import { browserStorage } from '../services/prediction/safe-storage';
import {
  ACTIVE_RIDE_KEY, ActiveRide, LIKELY_MARGIN_MIN, LegOption, MIN_TRANSFER_MARGIN_MIN, boardsNow, samePass, stillToBoard, waitIsOver, MAX_TRIP_LEGS, MAX_WALK_MINUTES, RideProgress, Trip, TripLeg,
  ownWalk, readActiveRide, routeLabel, stopsWord, tripStory, tripWalks, withWalk
} from '../services/trip/trip';
import { TimelineLeg, choiceCost, tripTimeline } from '../services/trip/trip-timeline';
import { tripIsOver } from '../services/trip/ongoing-trip';
import { TRIP_GLYPHS } from './trip-glyphs';
import { RailHeightDirective } from './rail-height.directive';
import { TripAheadComponent } from '../trip-ahead/trip-ahead.component';
import { ArtPlateComponent } from '../art-plate/art-plate.component';
import { ArtService } from '../services/art.service';
import { RidePip, busStopsBetween, markerOnPips, pipsThatFit, ridePips, trainHeadsPast, trainStopsBetween } from '../services/trip/trip-stops';
import { PatternsResponse } from '../services/bus-follow-fallback';
import { lineSequence } from '../services/line-sequence';
import {
  VehicleApproach, approachWords, busAlightFromArrivals, busApproach, busLegOptions, busRideProgress, estimateAlights,
  trainAlightFromArrivals, trainApproach, trainLegOptions, trainRideProgress
} from '../services/trip/trip-options';
import { TimetableResponse, TimetableRide, ridesOf, timetableRideUrl } from '../services/timetable';
import { environment } from '../../environments/environment';
import { knownRoute, lastRideSentence, serviceEnd, timetableFrom, withTimetable } from '../services/trip/trip-timetable';

/** Boarding times asked of the timetable are rounded to this. */
const RIDE_ROUND_MS = 10 * 60_000;

/** Last rides are asked from the quarter hour. */
const END_STEP_MS = 15 * 60_000;
import { BustimeResponse } from '../busResponse';
import { CTAComprehensiveData, TRAIN_LINE_CSS_MAP, TRAIN_ROUTE_ID_TO_LINE_NAME, TrainApiResponse } from '../trainResponse';

/** One vehicle the rider can say they are on, as a tappable time. */
interface TimeChoice {
  option: LegOption;
  minutes: string;
  clock: string;
  picked: boolean;
}

/** One leg as the line draws it: its stops, its ride and the walk onto it. */
interface LegLine {
  index: number;
  leg: TripLeg;
  label: string;
  color: string;
  plan: TimelineLeg;
  first: boolean;
  last: boolean;
  /** Times on the stops: when it leaves and when it gets in, or empty when not known. */
  boardClock: string;
  alightClock: string;
  /** How long the ride takes, for the rail's time column. */
  rideMinutes: string;
  /** Minutes until it leaves, for the next leg to board: 0 when due, null when not shown. */
  boardIn: number | null;
  /** For a leg planned on a ride from CTA's timetable: that it is scheduled, not tracked yet. */
  scheduledNote: string;
  /** "to Loop", from the planned vehicle. */
  toward: string;
  /** The [ ARRIVING ] style tag for the planned vehicle, kept from the arrivals screens. */
  tag: string;
  /** What the rider can tap to pick a vehicle and say they are on it; only on the next leg to board. */
  times: TimeChoice[];
  /** The walk onto this leg (legs after the first). */
  walkMinutes: number;
  verdict: string;
  verdictTone: 'likely' | 'tight' | 'none' | '';
  /** Where the marker sits on this leg, if the rider is on it: a share of the ride rail, or a stop. */
  youOnRide: number | null;
  youAtBoard: boolean;
  youOnWalk: boolean;
  youAtEnd: boolean;
  loading: boolean;
  failed: boolean;
  /** The planned vehicle is listed where it is boarded but not yet where the rider gets off. */
  alightUnknown: boolean;
  /** Its time off comes from CTA's timetable, as CTA has not timed it there yet. */
  alightEstimated: boolean;
  /** When this leg's last ride leaves tonight, or its first once service has stopped; empty when not soon. */
  lastRide: string;
  /** A later leg that cannot be planned yet: its next few times at the stop, as words. */
  listed: string;
  /** The rider picked this leg's vehicle and is waiting for it at the stop. */
  waiting: boolean;
  /** The planned vehicle is at the stop: the button says the rider is on it, not that they will take it. */
  boardNow: boolean;
  /** Where the planned vehicle is on its way to the boarding stop, in words; empty when not known. */
  approach: string;
  /** The stop the ridden vehicle heads to next, when following it says. */
  nextStop: string;
  /** The stops on the way, as marks on the ride's line; empty when their order is not known. */
  pips: RidePip[];
  /** How many stops the ride makes on the way, for screen readers; null when not known. */
  between: number | null;
}

/** How long the approaching vehicle's last known place is kept when a refresh finds nothing. */
const APPROACH_HOLD_MS = 2 * 60 * 1000;

/** "7:31, 7:39 and 7:46". */
function listWords(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

@Component({
  selector: 'app-trip',
  templateUrl: './trip.component.html',
  styleUrls: ['./trip-line.css', './trip.component.css', './trip-head.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RailHeightDirective, TripAheadComponent, ArtPlateComponent]
})
export class TripComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly busService = inject(BusService);
  private readonly trainService = inject(TrainService);
  private readonly favoritesService = inject(FavoritesService);
  private readonly ongoing = inject(OngoingTripService);
  private readonly clock = inject(ClockService);
  private readonly artService = inject(ArtService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly storage = browserStorage();

  private readonly refreshInterval = 30 * 1000;
  readonly maxWalk = MAX_WALK_MINUTES;
  readonly glyphs = TRIP_GLYPHS;

  private readonly params = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  private readonly tripId = computed(() => this.params().get('id') ?? '');

  /** Read from the phone after the first render; null until then, or when there is no such trip. */
  readonly trip = signal<Trip | null>(null);
  readonly missing = signal(false);
  readonly ride = signal<ActiveRide | null>(null);

  private readonly legs = computed(() => (this.trip()?.legs ?? []).slice(0, MAX_TRIP_LEGS));
  readonly walks = computed(() => {
    const trip = this.trip();
    return trip ? tripWalks(trip) : [];
  });

  // ── What to ask CTA ──

  /** Whether leg `i`'s two stops are worth asking about right now. */
  private needsStops(i: number): boolean {
    const legs = this.legs();
    if (i >= legs.length) {
      return false;
    }
    const ride = this.ride();
    if (!ride) {
      return true;
    }
    if (i > ride.legIndex) {
      return true;
    }
    // Waiting for a vehicle: its stop's arrivals say when it comes, and that it has gone by.
    if (i === ride.legIndex && ride.waiting && ride.alightedAt === undefined) {
      return true;
    }
    // The leg being ridden: only to find the vehicle at the alight stop when following it fails.
    return i === ride.legIndex && ride.alightedAt === undefined && this.followMissing();
  }

  private stopsUrl(i: number): string | undefined {
    if (!this.needsStops(i)) {
      return undefined;
    }
    const leg = this.legs()[i];
    return leg.mode === 'bus'
      ? this.busService.stopsArrivalsUrl([leg.boardId, leg.alightId])
      : this.trainService.arrivalsUrl(leg.boardId, leg.alightId);
  }

  // One resource per leg, up to MAX_TRIP_LEGS.
  // Each resource asks by a computed URL string: a resource starts a fresh request, and drops what it
  // has, whenever its request function runs again, even for the same address, so it must only run
  // when the address itself changes.
  private readonly stopsUrls = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => computed(() => this.stopsUrl(i)));
  private readonly stopsResources = this.stopsUrls.map(url => httpResource<unknown>(() => url()));
  private readonly stopsReceived = this.stopsUrls.map(() => signal(0));

  // ── CTA's timetable ──

  // For each leg, the scheduled rides nearest the boarding times of vehicles CTA has not timed at
  // the alight stop yet (a bus past where predictions reach, a train to a terminal CTA never times),
  // so the trip can still be timed. Only a ride's length is used, which hardly moves within ten
  // minutes, so the times asked are rounded to ten and the address changes only when one passes a
  // mark. Asked by a computed URL like the rest, and held between answers so a refresh never blanks a time.
  private readonly ridesUrls = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => computed(() => {
    const leg = this.legs()[i];
    if (!leg || !this.needsStops(i)) {
      return undefined;
    }
    const departs = this.liveOptions()[i]?.filter(option => !Number.isFinite(option.alightEpochMs))
      .map(option => Math.round(option.boardEpochMs / RIDE_ROUND_MS) * RIDE_ROUND_MS) ?? [];
    return departs.length
      ? timetableRideUrl(environment.ctaBaseURL, leg.route, leg.boardId, leg.alightId, { departs: [...new Set(departs)] })
      : undefined;
  }));
  private readonly ridesResources = this.ridesUrls.map(url => httpResource<TimetableResponse>(() => url()));

  // For each leg, when its last ride tonight leaves (or, once service has stopped, when the first
  // one does), asked from the quarter hour so the address changes four times an hour.
  private readonly endFrom = computed(() => Math.floor(this.clock.now() / END_STEP_MS) * END_STEP_MS);
  private readonly endUrls = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => computed(() => {
    const leg = this.legs()[i];
    return leg ? timetableRideUrl(environment.ctaBaseURL, leg.route, leg.boardId, leg.alightId, { after: this.endFrom(), limit: 1 }) : undefined;
  }));
  private readonly endResources = this.endUrls.map(url => httpResource<TimetableResponse>(() => url()));
  private readonly serviceEnds = computed(() => this.endResources.map(resource =>
    resource.hasValue() ? serviceEnd(knownRoute(resource.value()), this.endFrom()) : null));
  private readonly heldRides = this.ridesUrls.map(() => signal<TimetableRide[]>([]));

  // For each leg, CTA's timetable past the last vehicle CTA lists, so a connection that nothing live
  // can make yet is still planned on a scheduled ride, marked as such until a live one replaces it.
  // Asked from the last live time rounded down to ten minutes, so the address changes only when
  // that passes a mark; held between answers like the rides above.
  private readonly timetableUrls = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => computed(() => {
    const leg = this.legs()[i];
    if (!leg || !this.needsStops(i)) {
      return undefined;
    }
    const from = timetableFrom(this.liveOptions()[i] ?? [], this.clock.now(), RIDE_ROUND_MS);
    return timetableRideUrl(environment.ctaBaseURL, leg.route, leg.boardId, leg.alightId, { after: from, limit: 10 });
  }));
  private readonly timetableResources = this.timetableUrls.map(url => httpResource<TimetableResponse>(() => url()));
  private readonly heldTimetable = this.timetableUrls.map(() => signal<TimetableRide[]>([]));

  private readonly ridingLeg = computed(() => {
    const ride = this.ride();
    return ride && ride.alightedAt === undefined && !ride.waiting ? this.legs()[ride.legIndex] : undefined;
  });

  /** The leg being ridden right now, or null. */
  readonly progressLeg = computed(() => this.ridingLeg() ? this.ride()!.legIndex : null);

  private readonly followUrl = computed(() => {
    const ride = this.ride();
    const leg = this.ridingLeg();
    if (!ride || !leg) {
      return undefined;
    }
    return leg.mode === 'bus' ? this.busService.followUrl(+ride.vehicleId) : this.trainService.followUrl(ride.vehicleId);
  });
  private readonly follow = httpResource<unknown>(() => this.followUrl());
  private readonly followReceived = signal(0);

  private readonly followProgress = computed<RideProgress | null>(() => {
    const leg = this.ridingLeg();
    if (!leg || !this.follow.hasValue()) {
      return null;
    }
    const value = this.follow.value();
    return leg.mode === 'bus'
      ? busRideProgress((value as BustimeResponse)?.prd, leg, this.followReceived(), this.clock.now())
      : trainRideProgress(value as TrainApiResponse, leg, this.followReceived());
  });

  /**
   * The stop the ridden vehicle heads to next. From the ride's progress when it has one, else straight
   * from following it, which names the next stop even before CTA times the stop the rider gets off at.
   */
  private readonly rideNextStop = computed(() => {
    const fromProgress = this.progress()?.nextStop;
    if (fromProgress) {
      return fromProgress;
    }
    const leg = this.ridingLeg();
    if (!leg || !this.follow.hasValue()) {
      return '';
    }
    const value = this.follow.value();
    const where = leg.mode === 'bus'
      ? busApproach((value as BustimeResponse)?.prd, leg)
      : trainApproach(value as TrainApiResponse, leg);
    return where?.nextStop ?? '';
  });

  /** CTA answered, but following the vehicle by id gave nothing about the alight stop. */
  private readonly followMissing = computed(() =>
    !!this.ridingLeg() && (!!this.follow.error() || (this.follow.hasValue() && !this.followProgress())));

  /** How far along the ridden vehicle is: from following it, else from the alight stop's arrivals. */
  readonly progress = computed<RideProgress | null>(() => {
    const fromFollow = this.followProgress();
    if (fromFollow) {
      return fromFollow;
    }
    const ride = this.ride();
    const leg = this.ridingLeg();
    if (!ride || !leg) {
      return null;
    }
    const resource = this.stopsResources[ride.legIndex];
    if (!resource?.hasValue()) {
      return null;
    }
    const received = this.stopsReceived[ride.legIndex]();
    return leg.mode === 'bus'
      ? busAlightFromArrivals(resource.value() as BustimeResponse, leg, ride.vehicleId, received, this.clock.now())
      : trainAlightFromArrivals(resource.value() as TrainApiResponse, leg, ride.vehicleId, received);
  });

  /** While waiting: the vehicle as the boarding stop lists it, null once it is not listed there. */
  private readonly waitingAtBoard = computed<number | null | undefined>(() => {
    const ride = this.ride();
    if (!ride?.waiting || ride.alightedAt !== undefined) {
      return undefined;
    }
    const leg = this.legs()[ride.legIndex];
    const resource = this.stopsResources[ride.legIndex];
    if (!leg || !resource?.hasValue() || resource.isLoading()) {
      return undefined;
    }
    // The alight helpers find a vehicle at a leg's alight stop; asked about the boarding stop instead.
    const atBoard = { ...leg, alightId: leg.boardId };
    const received = this.stopsReceived[ride.legIndex]();
    const found = leg.mode === 'bus'
      ? busAlightFromArrivals(resource.value() as BustimeResponse, atBoard, ride.vehicleId, received, this.clock.now())
      : trainAlightFromArrivals(resource.value() as TrainApiResponse, atBoard, ride.vehicleId, received);
    // A later trip of the same run is not the one being waited for: the one waited for has gone by.
    return found && samePass(found.alightEpochMs, ride.boardAt) ? found.alightEpochMs : null;
  });

  /** The last time the ridden vehicle was predicted at the alight stop; kept when the prediction drops off. */
  private readonly lastAlight = signal<number | null>(null);

  /** The vehicles each leg can be ridden on, as CTA's trackers give them. */
  private readonly liveOptions = computed<LegOption[][]>(() => this.legs().map((leg, i) => {
    const resource = this.stopsResources[i];
    if (!resource?.hasValue()) {
      return [];
    }
    const received = this.stopsReceived[i]();
    return leg.mode === 'bus'
      ? busLegOptions(resource.value() as BustimeResponse, leg, received, this.clock.now())
      : trainLegOptions(resource.value() as TrainApiResponse, leg, received, this.headsPast(i));
  }));

  /** The same, with a time off from CTA's timetable for any CTA has not timed there yet. */
  readonly legOptions = computed<LegOption[][]>(() => this.liveOptions().map((options, i) =>
    estimateAlights(options, this.heldRides[i]())));

  /**
   * What the trip is planned on: the live vehicles, then CTA's timetable past them. Only once CTA
   * has answered for the leg, so a scheduled ride never stands in while live times are on their way.
   */
  private readonly planOptions = computed<LegOption[][]>(() => this.legOptions().map((options, i) =>
    this.stopsResources[i]?.hasValue() ? withTimetable(options, this.heldTimetable[i](), this.clock.now()) : options));

  /** For a train leg: whether a train with a given headsign passes the alight station, by the line's order. */
  private headsPast(i: number): ((headsign: string) => boolean) | undefined {
    const leg = this.legs()[i];
    const resource = this.stopData[i];
    if (leg?.mode !== 'train' || !resource?.hasValue()) {
      return undefined;
    }
    const data = resource.value() as CTAComprehensiveData | null;
    const sequence = lineSequence(data, leg.route, leg.boardId, leg.alightId);
    return headsign => trainHeadsPast(sequence, id => data?.stations?.[id]?.name ?? '', leg.boardId, leg.alightId, headsign);
  }

  readonly story = computed(() => {
    const trip = this.trip();
    if (!trip) {
      return null;
    }
    return tripStory({ ...trip, legs: this.legs() }, this.planOptions(), this.walks(), this.ride(), this.progress(), this.clock.now());
  });

  /** The vehicle the rider tapped on the next leg to board; the line is drawn as if they take it. */
  readonly chosen = signal<string | null>(null);

  readonly timeline = computed(() =>
    tripTimeline(this.legs().length, this.planOptions(), this.walks(), this.ride(), this.progress(), this.clock.now(), this.chosen()));

  /** Each leg's stops on the way, in the order the vehicle reaches them; null when not known. */
  private readonly stopData = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => i).map(i => rxResource<unknown, { mode: string; route: string } | undefined>({
    params: () => {
      const leg = this.legs()[i];
      return leg ? { mode: leg.mode, route: leg.route } : undefined;
    },
    stream: ({ params }) => params.mode === 'bus'
      ? this.busService.patterns(params.route)
      : this.trainService.getComprehensiveData()
  }));

  private readonly stopsBetween = computed(() => this.legs().map((leg, i) => {
    const resource = this.stopData[i];
    if (!resource?.hasValue()) {
      return null;
    }
    const value = resource.value();
    if (leg.mode === 'bus') {
      return busStopsBetween(value as PatternsResponse, leg.direction, leg.boardId, leg.alightId);
    }
    const data = value as CTAComprehensiveData | null;
    const sequence = lineSequence(data, leg.route, leg.boardId, leg.alightId);
    return trainStopsBetween(sequence, id => data?.stations?.[id]?.name ?? '', leg.boardId, leg.alightId);
  }));

  /** How tall each ride's line is drawn, measured on the page. */
  readonly railHeights = signal<number[]>([0, 0]);

  setRailHeight(index: number, height: number): void {
    const rounded = Math.round(height);
    if (this.railHeights()[index] !== rounded) {
      this.railHeights.update(heights => heights.map((h, i) => i === index ? rounded : h));
    }
  }

  private readonly ridePips = computed(() => this.stopsBetween().map((names, i) =>
    names ? ridePips(names, pipsThatFit(this.railHeights()[i] ?? 0)) : null));

  /** The next leg to board, and the vehicle planned on it, while that vehicle is still on its way. */
  private readonly approachTarget = computed(() => {
    const index = this.timeline().legs.findIndex(leg => leg.boardable && leg.state === 'upcoming' && !!leg.vehicleId
      && !leg.fromTimetable);
    const leg = this.legs()[index];
    return leg ? { index, leg, vehicleId: this.timeline().legs[index].vehicleId! } : null;
  });

  /** Following that vehicle by id, for the stops it still has before the boarding stop. */
  private readonly approachUrl = computed(() => {
    const target = this.approachTarget();
    if (!target) {
      return undefined;
    }
    return target.leg.mode === 'bus'
      ? this.busService.followUrl(+target.vehicleId)
      : this.trainService.followUrl(target.vehicleId);
  });
  private readonly approachFollow = httpResource<unknown>(() => this.approachUrl());

  /** The last place the approaching vehicle was seen, kept through a refresh that comes back empty. */
  private lastApproach: { key: string; where: VehicleApproach; seenAt: number } | null = null;

  /** Where the vehicle planned on the next leg to board is heading next. */
  private readonly approach = computed<{ index: number; where: VehicleApproach } | null>(() => {
    const target = this.approachTarget();
    if (!target) {
      return null;
    }
    const key = `${target.index}:${target.vehicleId}`;
    const value = this.approachFollow.hasValue() ? this.approachFollow.value() : undefined;
    const where = value === undefined ? null : target.leg.mode === 'bus'
      ? busApproach((value as BustimeResponse)?.prd, target.leg)
      : trainApproach(value as TrainApiResponse, target.leg);
    const now = this.clock.now();
    if (where) {
      this.lastApproach = { key, where, seenAt: now };
      return { index: target.index, where };
    }
    // CTA's follow answer now and then comes back empty for a vehicle sitting at a stop; keep the last
    // answer for the same vehicle a little while rather than drop the row and bring it straight back.
    const last = this.lastApproach;
    return last && last.key === key && now - last.seenAt < APPROACH_HOLD_MS ? { index: target.index, where: last.where } : null;
  });

  /**
   * What the picked vehicle does to the arrival, in words, against the soonest one on the same leg:
   * "The 10:03 PM gets you there 19 min later than the 9:44 PM." Empty when nothing later is picked.
   */
  readonly choiceNote = computed(() => {
    const soonest = tripTimeline(this.legs().length, this.planOptions(), this.walks(), this.ride(), this.progress(), this.clock.now());
    const cost = choiceCost(soonest, this.timeline());
    if (!cost) {
      return '';
    }
    const picked = formatClockTime(cost.pickedBoardMs);
    const first = formatClockTime(cost.soonestBoardMs);
    const by = Math.abs(cost.laterByMin);
    return cost.laterByMin === 0
      ? `The ${picked} gets you there at the same time as the ${first}.`
      : `The ${picked} gets you there ${by} min ${cost.laterByMin > 0 ? 'later' : 'sooner'} than the ${first}.`;
  });

  /** Where the trip ends: the last ride's stop, whose artwork hangs beside the trip's name. */
  readonly destinationLeg = computed(() => this.legs().at(-1) ?? null);
  readonly destinationArt = computed(() => {
    const leg = this.destinationLeg();
    if (!leg) {
      return null;
    }
    return this.artService.pick(leg.mode === 'bus'
      ? { kind: 'bus', stopId: leg.alightId }
      : { kind: 'train', line: leg.route, stopId: leg.alightId });
  });
  readonly destinationLine = computed(() => {
    const leg = this.destinationLeg();
    return leg?.mode === 'train' ? TRAIN_ROUTE_ID_TO_LINE_NAME[leg.route] ?? '' : '';
  });
  /** Pinned over the gallery view: where the trip ends and, when it can be timed, when. */
  readonly destinationPinned = computed(() => {
    const leg = this.destinationLeg();
    if (!leg) {
      return null;
    }
    const at = this.arrivalClock();
    return at ? `At ${leg.alightName} ${at}${this.arrivalScheduled() ? ', on the timetable' : ''}` : `On the way to ${leg.alightName}`;
  });

  /** The arrival rests on a ride from CTA's timetable somewhere along the way. */
  readonly arrivalScheduled = computed(() =>
    this.timeline().legs.some(leg => leg.state === 'upcoming' && leg.fromTimetable));

  readonly arrivalClock = computed(() => {
    const at = this.timeline().arrivalEpochMs;
    return Number.isFinite(at) ? formatClockTime(at) : '';
  });

  /**
   * The line's rows: a walk, the boarding stop, the ride and the stop off, per leg. The rides are
   * `auto` and everything else `min-content`, so when the line is taller than its rows (it takes the
   * height left on the screen) the grid stretches only the rides, and a short trip fills the screen
   * instead of leaving it empty below. Not `fr`: with no definite height, every fr grows to the
   * tallest ride's content, so a ride with the time pills in it pushes a long ride off the screen.
   */
  readonly lineRows = computed(() => this.lines()
    .map(l => `${l.first ? '' : 'min-content '}${l.approach ? 'min-content ' : ''}min-content auto min-content`).join(' '));

  readonly lines = computed<LegLine[]>(() => {
    const now = this.clock.now();
    const timeline = this.timeline();
    const legs = this.legs();
    const options = this.legOptions();
    const you = timeline.you;
    return legs.map((leg, index) => {
      const plan = timeline.legs[index];
      const resource = this.stopsResources[index];
      const clock = (at: number) => Number.isFinite(at) ? formatClockTime(at) : '';
      const untilMin = Math.round((plan.boardEpochMs - now) / 60_000);
      const times: TimeChoice[] = plan.boardable && plan.state === 'upcoming'
        ? [...options[index]].sort((a, b) => a.boardEpochMs - b.boardEpochMs).slice(0, 4).map(option => {
          const minutes = Math.round((option.boardEpochMs - now) / 60_000);
          return {
            option,
            minutes: minutes <= 1 ? 'Due' : `${minutes} min`,
            clock: formatClockTime(option.boardEpochMs),
            picked: option.vehicleId === plan.vehicleId
          };
        })
        : [];
      let verdict = '';
      let verdictTone: LegLine['verdictTone'] = '';
      if (index > 0 && plan.state === 'upcoming') {
        if (plan.connection && plan.fromTimetable) {
          const spare = plan.connection.marginMinutes === 1 ? '1 min' : `${plan.connection.marginMinutes} min`;
          verdict = `${spare} to spare on CTA's timetable`;
          verdictTone = 'tight';
        } else if (plan.connection) {
          const spare = plan.connection.marginMinutes === 1 ? '1 min' : `${plan.connection.marginMinutes} min`;
          // A timetable train is held at tight however long the wait, so say why rather than "Tight".
          verdict = plan.connection.confidence === 'likely' ? `${spare} to spare`
            : plan.connection.marginMinutes >= LIKELY_MARGIN_MIN ? `${spare} to spare, if it runs to the timetable`
            : `Tight, ${spare} to spare`;
          verdictTone = plan.connection.confidence;
        } else if (!resource?.isLoading()) {
          const before = timeline.legs[index - 1];
          const waiting = !!before?.vehicleId && !Number.isFinite(before.alightEpochMs);
          verdict = waiting
            ? `Picked once the ${routeLabel(legs[index - 1])} has a time at ${legs[index - 1].alightName}`
            : 'Nothing you can make is listed yet';
          verdictTone = 'none';
        }
      }
      const unplanned = plan.state === 'upcoming' && !plan.vehicleId && !plan.boardable && index > 0;
      // Only what leaves after the rider could be there: once off the leg before and walked over, or
      // when that is not timed yet, at least after the leg before leaves.
      const before = timeline.legs[index - 1];
      const walkMs = (this.walks()[index - 1] ?? 0) * 60_000;
      // The same one-minute margin the pick asks for, so a listed time is always one the rider can make.
      const readyAt = Number.isFinite(before?.alightEpochMs) ? before.alightEpochMs + walkMs + MIN_TRANSFER_MARGIN_MIN * 60_000
        : Number.isFinite(before?.boardEpochMs) ? before.boardEpochMs : -Infinity;
      const earliest = Math.max(now - 60_000, readyAt);
      const soon = unplanned
        ? [...options[index]].filter(option => option.boardEpochMs >= earliest)
          .sort((a, b) => a.boardEpochMs - b.boardEpochMs).slice(0, 3).map(option => formatClockTime(option.boardEpochMs))
        : [];
      const listed = soon.length ? `Leaving ${leg.boardName} at ${listWords(soon)}` : '';
      const ride = this.ride();
      const waiting = !!ride?.waiting && ride.alightedAt === undefined && ride.legIndex === index;
      const approach = this.approach();
      const pips = this.ridePips()[index];
      const estimated = !!plan.vehicleId && !!options[index]?.some(option => option.estimated
        && option.vehicleId === plan.vehicleId && Math.abs(option.boardEpochMs - plan.boardEpochMs) < 60_000);
      const youOnRide = you.at === 'ride' && you.leg === index && plan.progress !== null
        ? (pips ? markerOnPips(pips.positions, plan.stopsLeft, plan.progress) : plan.progress) : null;
      return {
        index, leg, plan,
        label: routeLabel(leg),
        color: this.legColor(leg),
        first: index === 0,
        last: index === legs.length - 1,
        boardClock: plan.state === 'upcoming' ? clock(plan.boardEpochMs) : '',
        alightClock: estimated && plan.state === 'upcoming' ? `about ${clock(plan.alightEpochMs)}` : clock(plan.alightEpochMs),
        rideMinutes: Number.isFinite(plan.boardEpochMs) && Number.isFinite(plan.alightEpochMs)
          ? `${Math.max(1, Math.round((plan.alightEpochMs - plan.boardEpochMs) / 60_000))} min` : '',
        boardIn: plan.boardable && plan.state === 'upcoming' && !plan.fromTimetable && Number.isFinite(plan.boardEpochMs)
          ? (untilMin <= 1 ? 0 : untilMin) : null,
        toward: plan.headsign ? `to ${plan.headsign}` : '',
        scheduledNote: plan.fromTimetable
          ? `Scheduled at ${clock(plan.boardEpochMs)}, not live yet. Live times show here once CTA tracks it.` : '',
        tag: plan.status === 'due' ? '[ ARRIVING ]' : plan.status === 'delayed' ? '[ DELAYED ]'
          : plan.status === 'scheduled' ? '[ SCHEDULED ]' : '',
        times,
        walkMinutes: index > 0 ? this.walks()[index - 1] ?? 0 : 0,
        verdict, verdictTone,
        youOnRide,
        youAtBoard: you.at === 'stop' && you.leg === index,
        youOnWalk: you.at === 'walk' && you.leg === index - 1,
        youAtEnd: you.at === 'end' && index === legs.length - 1,
        loading: plan.state === 'upcoming' && !!resource && resource.isLoading() && !resource.hasValue(),
        failed: plan.state === 'upcoming' && !!resource?.error() && !resource.hasValue(),
        alightUnknown: plan.state === 'upcoming' && !!plan.vehicleId && !Number.isFinite(plan.alightEpochMs),
        alightEstimated: plan.state === 'upcoming' && estimated,
        lastRide: plan.state === 'upcoming' ? lastRideSentence(leg, this.serviceEnds()[index] ?? null, now) ?? '' : '',
        listed,
        waiting,
        boardNow: boardsNow(plan, now),
        approach: approach?.index === index && !boardsNow(plan, now) ? approachWords(approach.where, leg.boardName) : '',
        nextStop: plan.state === 'riding' ? this.rideNextStop() : '',
        pips: pips?.pips ?? [],
        between: this.stopsBetween()[index]?.length ?? null
      };
    });
  });

  /** What the rider is on right now, for the marker's colour and glyph. */
  readonly youColor = computed(() => {
    const you = this.timeline().you;
    return you.at === 'ride' ? this.legColor(this.legs()[you.leg]) : 'var(--text-primary)';
  });

  stopsLeftWord(count: number | null): string {
    return count === null ? '' : `${stopsWord(count)} left`;
  }

  pick(vehicleId: string): void {
    this.chosen.set(vehicleId);
  }

  readonly refreshing = computed(() =>
    this.follow.isLoading() || this.approachFollow.isLoading() || this.stopsResources.some(resource => resource.isLoading()));

  constructor() {
    afterNextRender(() => this.load());

    effect(() => {
      if (this.follow.status() === 'resolved') {
        this.followReceived.set(Date.now());
      }
    });
    this.stopsResources.forEach((resource, i) => effect(() => {
      if (resource.status() === 'resolved') {
        this.stopsReceived[i].set(Date.now());
      }
    }));
    // Keep the timetable's rides between answers, so a new boarding time never blanks a time off.
    this.ridesResources.forEach((resource, i) => effect(() => {
      if (resource.hasValue()) {
        this.heldRides[i].set(ridesOf(resource.value()).filter((ride): ride is TimetableRide => !!ride));
      }
    }));
    this.timetableResources.forEach((resource, i) => effect(() => {
      if (resource.hasValue()) {
        this.heldTimetable[i].set(ridesOf(resource.value()).filter((ride): ride is TimetableRide => !!ride));
      }
    }));

    // Waiting for a vehicle: keep its time at the stop, and once the stop no longer lists it and that
    // time has come, it has left with the rider on it.
    effect(() => {
      const atBoard = this.waitingAtBoard();
      const ride = this.ride();
      if (atBoard === undefined || !ride?.waiting) {
        return;
      }
      const now = this.clock.now();
      if (atBoard !== null) {
        if (Math.abs((ride.boardAt ?? NaN) - atBoard) >= 30_000 || ride.boardAt === undefined) {
          this.saveRide({ ...ride, boardAt: atBoard });
        }
        return;
      }
      if (waitIsOver(false, ride.boardAt, now)) {
        this.onItNow();
      }
    });

    // Marked as ridden, but following it shows the boarding stop still ahead: the rider cannot be on
    // it yet, so it goes back to being waited for at that stop, with its time there, and the trip is
    // timed from it. It turns into the ride again once it has come.
    effect(() => {
      const ride = this.ride();
      if (!ride || ride.waiting || ride.alightedAt !== undefined) {
        return;
      }
      const boardAt = stillToBoard(this.followProgress(), this.clock.now());
      if (boardAt !== null) {
        this.lastAlight.set(null);
        this.saveRide({
          tripId: ride.tripId, legIndex: ride.legIndex, vehicleId: ride.vehicleId, startedAt: ride.startedAt,
          waiting: true, boardAt
        });
      }
    });

    // Remember where the ridden vehicle was due at the alight stop; once CTA stops listing it there
    // and that time has come, the rider is off.
    effect(() => {
      const progress = this.progress();
      if (progress) {
        this.lastAlight.set(progress.alightEpochMs);
        return;
      }
      const last = this.lastAlight();
      const ride = this.ride();
      if (ride && ride.alightedAt === undefined && last !== null && this.followMissing()
        && this.clock.now() >= last - 60_000) {
        this.saveRide({ ...ride, alightedAt: last });
      }
    });

    // Got to the end of the trip AUTO_END_AFTER_MS ago: the trip ends by itself.
    effect(() => {
      const ride = this.ride();
      if (ride && tripIsOver(ride, this.legs().length, this.clock.now())) {
        this.endTrip();
      }
    });

    const intervalId = setInterval(() => this.refresh(), this.refreshInterval);
    this.destroyRef.onDestroy(() => clearInterval(intervalId));
  }

  private load(): void {
    const trip = this.favoritesService.getTrip(this.tripId()) ?? null;
    this.trip.set(trip);
    this.missing.set(!trip);
    if (trip) {
      this.ride.set(readActiveRide(this.storage.get(ACTIVE_RIDE_KEY), trip.id, Date.now()));
    }
  }

  refresh(): void {
    if (this.ridingLeg()) {
      this.follow.reload();
    }
    if (this.approachTarget()) {
      this.approachFollow.reload();
    }
    this.stopsResources.forEach((resource, i) => {
      if (this.needsStops(i)) {
        resource.reload();
      }
    });
  }

  /**
   * "I'm on this" or "I'll take this": the rider says which vehicle they ride on this leg. One that is
   * not at the stop yet is waited for, so the line keeps them at the stop until it has come.
   */
  board(legIndex: number, vehicleId: string): void {
    const trip = this.trip();
    if (!trip) {
      return;
    }
    this.lastAlight.set(null);
    this.chosen.set(null);
    const now = Date.now();
    const option = this.legOptions()[legIndex]?.find(o => o.vehicleId === vehicleId);
    const waiting = !!option && !boardsNow(option, now);
    this.saveRide(waiting
      ? { tripId: trip.id, legIndex, vehicleId, startedAt: now, waiting: true, boardAt: option.boardEpochMs }
      : { tripId: trip.id, legIndex, vehicleId, startedAt: now });
  }

  /** The vehicle waited for has come (or the rider says it has): from now on they are riding it. */
  onItNow(): void {
    const ride = this.ride();
    if (!ride?.waiting) {
      return;
    }
    this.lastAlight.set(null);
    this.saveRide({ tripId: ride.tripId, legIndex: ride.legIndex, vehicleId: ride.vehicleId, startedAt: Date.now() });
  }

  /** "I got off": ends the ride on this leg now, whatever CTA says. */
  gotOff(): void {
    const ride = this.ride();
    if (ride) {
      this.chosen.set(null);
      this.saveRide({ ...ride, alightedAt: Date.now() });
    }
  }

  /** "Not on it": back to choosing, as if the ride had never been marked. */
  notOnIt(): void {
    const ride = this.ride();
    if (!ride) {
      return;
    }
    const trip = this.trip();
    if (ride.legIndex > 0 && trip) {
      // Back to having got off the leg before, so the connection stays worked out.
      this.saveRide({ tripId: trip.id, legIndex: ride.legIndex - 1, vehicleId: '-', startedAt: ride.startedAt, alightedAt: Date.now() });
      return;
    }
    this.endTrip();
  }

  endTrip(): void {
    this.lastAlight.set(null);
    this.chosen.set(null);
    this.ride.set(null);
    this.ongoing.end();
  }

  changeWalk(index: number, delta: number): void {
    const trip = this.trip();
    if (!trip) {
      return;
    }
    const updated = withWalk(trip, index, (this.walks()[index] ?? 0) + delta);
    this.trip.set(updated);
    this.favoritesService.saveTrip(updated);
  }

  resetWalk(index: number): void {
    const trip = this.trip();
    if (!trip) {
      return;
    }
    const updated = withWalk(trip, index, null);
    this.trip.set(updated);
    this.favoritesService.saveTrip(updated);
  }

  isOwnWalk(index: number): boolean {
    const trip = this.trip();
    return !!trip && ownWalk(trip, index);
  }

  private saveRide(ride: ActiveRide): void {
    this.ride.set(ride);
    this.ongoing.save(ride);
  }

  private legColor(leg: TripLeg): string {
    const cssVar = leg.mode === 'train' ? TRAIN_LINE_CSS_MAP[leg.route] : undefined;
    return cssVar ? `var(${cssVar})` : 'var(--text-primary)';
  }
}
