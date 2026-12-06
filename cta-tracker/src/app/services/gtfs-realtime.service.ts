import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../environments/environment';

export type GtfsFeedKind = 'trips' | 'vehicles' | 'alerts';

/**
 * URL builders for CTA's GTFS Realtime feeds, decoded to JSON by the API proxy (`/gtfsrt`). CTA
 * labels the feeds beta. Parse with the helpers in `line-status.ts`.
 */
@Injectable({ providedIn: 'root' })
export class GtfsRealtimeService {
  private readonly feedURL = `${environment.ctaBaseURL}/gtfsrt`;

  /** One feed, narrowed to a train line (`Red`) or bus route (`22`) by GTFS route id. */
  feedUrl(feed: GtfsFeedKind, route: string): string {
    return `${this.feedURL}?feed=${feed}&routes=${encodeURIComponent(route)}`;
  }
}

/** The proxy answers 503 with `needsKey` while CTA refuses every key it has for these feeds. */
export function needsGtfsKey(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 503 && error.error?.needsKey === true;
}
