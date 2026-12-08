import { RouterLink } from '@angular/router';
import { Component, ChangeDetectionStrategy, ElementRef, computed, input, signal, viewChild } from '@angular/core';
import { HttpResourceRef, httpResource } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { TimetableResponse, TimetableRide, timetableRideUrl } from '../services/timetable';
import { MAX_TRIP_LEGS, TripLeg } from '../services/trip/trip';
import { aheadSentences, knownRoute, pickedMoment, planAhead } from '../services/trip/trip-timetable';

let nextAheadId = 0;

function ridesOf(resource: HttpResourceRef<TimetableResponse | undefined>): readonly (TimetableRide | null)[] {
  return resource.hasValue() ? knownRoute(resource.value())?.rides ?? [] : [];
}

/** Rides asked per leg; enough to find one the rider can make after the walk. */
const RIDES_PER_LEG = 6;

/** "07:30" for a moment, as a time input holds it. */
function hhmm(ms: number): string {
  const at = new Date(ms);
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

/**
 * Plan for later: the trip at a time the rider picks, from CTA's timetable. Each leg asks for the
 * rides after the rider can be at its stop, so the legs are asked one after another, and only while
 * the sheet is open.
 */
@Component({
  selector: 'app-trip-ahead',
  templateUrl: './trip-ahead.component.html',
  styleUrls: ['./trip-ahead.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink]
})
export class TripAheadComponent {
  readonly legs = input.required<readonly TripLeg[]>();
  readonly walks = input.required<readonly number[]>();
  /** Where Change trip goes; no chip without one. */
  readonly editLink = input<string | null>(null);

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('sheet');

  protected readonly uid = `trip-ahead-${nextAheadId++}`;
  protected readonly open = signal(false);
  protected readonly time = signal('');
  /** When the sheet was opened or the time picked, so "today" and "tomorrow" hold still while it is open. */
  private readonly pickedAt = signal(0);

  protected readonly start = computed(() => this.open() ? pickedMoment(this.time(), this.pickedAt()) : NaN);

  private readonly urls = Array.from({ length: MAX_TRIP_LEGS }, (_, i) => computed(() => {
    const leg = this.legs()[i];
    const start = this.start();
    if (!leg || !Number.isFinite(start)) {
      return undefined;
    }
    let after = start;
    if (i > 0) {
      // Only the legs before this one are read, so no leg's address hangs on its own answer.
      const before = planAhead(this.legs().slice(0, i), this.walks(), this.resources.slice(0, i).map(ridesOf), start);
      if (before.stuck !== null || !Number.isFinite(before.arrival)) {
        return undefined;
      }
      after = before.arrival + 60_000;
    }
    return timetableRideUrl(environment.ctaBaseURL, leg.route, leg.boardId, leg.alightId,
      { after: Math.floor(after / 60_000) * 60_000, limit: RIDES_PER_LEG });
  }));
  private readonly resources = this.urls.map(url => httpResource<TimetableResponse>(() => url()));

  private readonly rides = computed(() => this.resources.map(ridesOf));

  protected readonly loading = computed(() => this.resources.some(resource => resource.isLoading()));
  protected readonly failed = computed(() => this.resources.some(resource => !!resource.error()));
  /** The timetable does not know one of the routes yet (it fills in when CTA's schedule is next read). */
  protected readonly unknown = computed(() => this.resources.some(resource =>
    resource.hasValue() && !knownRoute(resource.value())));

  protected readonly lines = computed(() => {
    const start = this.start();
    if (!Number.isFinite(start) || this.loading() || this.failed() || this.unknown()) {
      return [];
    }
    const legs = this.legs();
    const plan = planAhead(legs, this.walks(), this.rides(), start);
    return aheadSentences(plan, this.walks(), this.pickedAt());
  });

  openSheet(): void {
    const now = Date.now();
    this.pickedAt.set(now);
    if (!this.time()) {
      // Half an hour from now, on the next five minutes.
      this.time.set(hhmm(Math.ceil((now + 30 * 60_000) / 300_000) * 300_000));
    }
    this.open.set(true);
    this.dialog()?.nativeElement.showModal();
  }

  protected pickTime(value: string): void {
    this.pickedAt.set(Date.now());
    this.time.set(value);
  }

  protected close(): void {
    this.dialog()?.nativeElement.close();
  }

  /** A click on the dialog element itself is a click on its backdrop. */
  protected onDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close();
    }
  }
}
