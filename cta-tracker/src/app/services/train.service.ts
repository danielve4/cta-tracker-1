import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CTAComprehensiveData } from '../trainResponse';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class TrainService {
  private readonly baseURL = environment.ctaBaseURL;
  private readonly trainDataPath = 'traindata';
  private readonly trainDataURL = `${this.baseURL}/${this.trainDataPath}`;
  private readonly arrivalsURL = `${this.baseURL}/trainstoparrivals`;
  private readonly followURL = `${this.baseURL}/trainfollow`;
  private readonly positionsURL = `${this.baseURL}/trainpositions`;

  constructor(private http: HttpClient) {}

  getComprehensiveData(getCached = true): Observable<CTAComprehensiveData> {
    return (getCached && this.getCached(this.trainDataPath)) ||
      this.http.get<CTAComprehensiveData>(this.trainDataURL).pipe(tap((response: CTAComprehensiveData) => {
        if (response.lines) {
          localStorage.setItem(this.trainDataPath, JSON.stringify(response));
        }
      }));
  }

  /** With a destination, one request covers both stations: CTA takes up to four comma-separated mapids. */
  arrivalsUrl(mapId: string, destinationId?: string | null): string {
    return `${this.arrivalsURL}?stopId=${destinationId ? `${mapId},${destinationId}` : mapId}`;
  }

  followUrl(runNumber: string): string {
    return `${this.followURL}?vehicleId=${runNumber}`;
  }

  /** Every train on a line right now (Train Tracker `ttpositions`); `line` is a route id like `Red`. */
  positionsUrl(line: string): string {
    return `${this.positionsURL}?lines=${encodeURIComponent(line)}`;
  }

  private getCached(item: string): Observable<CTAComprehensiveData> | null {
    const cachedResult = localStorage.getItem(item);
    if (cachedResult) {
      try {
        return of(JSON.parse(cachedResult) as CTAComprehensiveData);
      } catch {
        console.log('Unable to cast and return cached ' + item);
      }
    }
    return null;
  }
}
