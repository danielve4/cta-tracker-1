import { Component, ChangeDetectionStrategy, signal, computed, effect, inject } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { httpResource } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BusService } from '../services/bus.service';
import { BustimeResponse, Stop, Error } from '../busResponse';
import { BusDetoursResponse, activeDetours } from '../services/bus-detours';
import { StopNote, stopListNotes } from '../services/stop-list-notes';
import { TimetableResponse, minutesFromStart, timetableAlongUrl } from '../services/timetable';
import { environment } from '../../environments/environment';

@Component({
  selector: 'app-stops',
  templateUrl: './stops.component.html',
  styleUrls: ['./stops.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink]
})
export class StopsComponent {
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly busService = inject(BusService);

  private readonly params = toSignal(this.activatedRoute.paramMap,
    { initialValue: this.activatedRoute.snapshot.paramMap });
  forRoute = computed(() => this.params().get('route') ?? '');
  forDirection = computed(() => this.params().get('direction') ?? '');
  searchTerm = signal('');

  private readonly stopsResource = rxResource({
    params: () => {
      const route = this.forRoute();
      const direction = this.forDirection();
      return route ? { route, direction } : undefined;
    },
    stream: ({ params }) => this.busService.stops(params.route, params.direction)
  });

  private readonly allStops = computed<Stop[]>(() =>
    this.stopsResource.hasValue() ? this.stopsResource.value().stops ?? [] : []);

  // Detours in force on this route and direction. A failed fetch marks nothing.
  private readonly detoursResource = httpResource<BusDetoursResponse>(() =>
    this.forRoute() ? this.busService.detoursUrl(this.forRoute(), this.forDirection()) : undefined);
  private readonly inForce = computed(() => {
    if (!this.detoursResource.hasValue()) {
      return [];
    }
    try {
      return activeDetours(this.detoursResource.value(), this.forRoute(), this.forDirection(), new Date());
    } catch {
      return [];
    }
  });
  // Only while one is in force: the live stop list, whose dtrrem / dtradd say which stops it skips
  // or adds (the saved list can be a day old).
  private readonly liveStopsResource = httpResource<BustimeResponse>(() =>
    this.inForce().length ? this.busService.stopsUrl(this.forRoute(), this.forDirection()) : undefined);

  /** What to say under each stop's name: a detour, or which of two same-name stops this is. */
  private readonly notes = computed(() => stopListNotes(
    this.allStops(),
    this.inForce(),
    this.liveStopsResource.hasValue() ? this.liveStopsResource.value().stops : undefined
  ));

  // CTA's timetable: minutes from the start of the route to each stop, this way. A side channel: a
  // failed fetch only leaves the list without them.
  private readonly alongResource = httpResource<TimetableResponse>(() =>
    timetableAlongUrl(environment.ctaBaseURL, this.forRoute()));
  private readonly along = computed(() => minutesFromStart(
    this.alongResource.hasValue() ? this.alongResource.value() : undefined, this.forRoute(), this.forDirection()));
  /** The stop the minutes count from, by name, for the line above the list. */
  alongFrom = computed(() => {
    const from = this.along()?.from;
    return from ? this.allStops().find(stop => stop.stpid === from)?.stpnm ?? null : null;
  });

  minutesFor(stop: Stop): number | undefined {
    return this.along()?.minutes.get(stop.stpid);
  }

  noteFor(stop: Stop): StopNote | undefined {
    return this.notes().get(stop.stpid);
  }

  stops = computed<Stop[]>(() => {
    const criteria = this.searchTerm().trim().toLowerCase();
    const stops = this.allStops();
    return criteria ? stops.filter(stop => stop.stpnm.toLowerCase().includes(criteria)) : stops;
  });

  error = computed<Error[] | null>(() => {
    if (this.stopsResource.error()) {
      return [{ stpid: '', msg: 'Network error' }];
    }
    return (this.stopsResource.hasValue() ? this.stopsResource.value().error : null) ?? null;
  });

  constructor() {
    // Reset the search box's effect on the list when navigating to a new route/direction,
    // matching the old behavior of reloading the full list on new route data.
    effect(() => {
      this.forRoute();
      this.forDirection();
      this.searchTerm.set('');
    });
  }

  search(criteria: string): void {
    this.searchTerm.set(criteria ?? '');
  }

  replaceSlash(value: string): string {
    return value.replace(/\//g, '-');
  }
}
