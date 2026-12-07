import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BustimeResponse, Direction } from '../busResponse';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { storedList } from './stored-list';
import { PatternsResponse, slimPatterns } from './bus-follow-fallback';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class BusService {
  private readonly baseURL = environment.ctaBaseURL;
  private readonly routesPath = 'busroutes';
  private readonly routesURL = `${this.baseURL}/${this.routesPath}`;
  private readonly routeDirectionsPath = 'busroutedirections';
  private readonly routeStopsPath = 'busroutestops';
  private readonly arrivalsURL = `${this.baseURL}/busstoparrivals`;
  private readonly followURL = `${this.baseURL}/busfollow`;
  private readonly detoursURL = `${this.baseURL}/busdetours`;
  private readonly scheduleURL = `${this.baseURL}/busschedule`;
  private readonly patternsPath = 'buspatterns';

  constructor(private http: HttpClient) {}

  routes(getCached = true): Observable<BustimeResponse> {
    return this.stored(this.routesPath, this.routesURL, getCached);
  }

  directions(route: string, getCached = true): Observable<BustimeResponse> {
    const path = `${this.routeDirectionsPath}?route=${route}`;
    return this.stored(path, `${this.baseURL}/${path}`, getCached).pipe(map(withDirectionIds));
  }

  stops(route: string, direction: string, getCached = true): Observable<BustimeResponse> {
    const path = `${this.routeStopsPath}?route=${route}&direction=${direction}`;
    return this.stored(path, `${this.baseURL}/${path}`, getCached);
  }

  /** The live stop list, for marking what a detour skips; never the saved copy, since detours change. */
  stopsUrl(route: string, direction: string): string {
    return `${this.baseURL}/${this.routeStopsPath}?${new URLSearchParams({ route, direction })}`;
  }

  arrivalsUrl(stopId: number): string {
    return `${this.arrivalsURL}?stopId=${stopId}`;
  }

  /** Arrivals at up to ten stops in one call, for following a bus that CTA lost by id. */
  stopsArrivalsUrl(stopIds: readonly string[]): string {
    return `${this.arrivalsURL}?stopId=${stopIds.join(',')}`;
  }

  /**
   * A route's stop patterns, in the order buses serve the stops: the saved copy, refreshed in the
   * background once it is a day old, like the stop lists.
   */
  patterns(route: string): Observable<PatternsResponse> {
    const path = `${this.patternsPath}?route=${route}`;
    return storedList<PatternsResponse>({
      key: path,
      fetch: () => this.http.get<PatternsResponse>(`${this.baseURL}/${path}`).pipe(map(slimPatterns)),
      isValid: response => !response.error && !!response.ptr?.length
    });
  }

  followUrl(vehicleId: number): string {
    return `${this.followURL}?vehicleId=${vehicleId}`;
  }

  /** The stop's next scheduled departures, from CTA's timetable; asked only when nothing is live there. */
  scheduleUrl(stopId: number): string {
    return `${this.scheduleURL}?stopId=${stopId}`;
  }

  /** Bus Tracker v3 detours on a route, in one direction when it is given. */
  detoursUrl(route: string, direction?: string): string {
    const params = new URLSearchParams({ route });
    if (direction) {
      params.set('direction', direction);
    }
    return `${this.detoursURL}?${params}`;
  }

  /** A route, direction or stop list: the saved copy, refreshed in the background once a day old. */
  private stored(key: string, url: string, useSaved: boolean): Observable<BustimeResponse> {
    return storedList({
      key,
      fetch: () => this.http.get<BustimeResponse>(url),
      isValid: response => !response.error,
      useSaved
    });
  }
}

/**
 * Bus Tracker v3 sends each direction as `{ id, name }`; v2 sent `{ dir }`, and lists cached in
 * localStorage before the move to v3 still look like that. Either becomes `{ id, name }`.
 */
function withDirectionIds(response: BustimeResponse): BustimeResponse {
  if (!response.directions) {
    return response;
  }
  const directions = (response.directions as Array<Partial<Direction> & { dir?: string }>).map(direction => {
    const id = direction.id ?? direction.dir ?? '';
    return { id, name: direction.name ?? id };
  });
  return { ...response, directions };
}
