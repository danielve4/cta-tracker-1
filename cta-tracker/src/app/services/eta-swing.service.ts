import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { browserStorage, nullStorage } from './prediction/safe-storage';
import { ETA_SWING_KEY, SwingArrival, SwingBaselines, observeArrivals, parseSwingBaselines, serializeSwingBaselines } from './eta-swing';

/**
 * Remembers the arrival time each live bus or train was first shown with at a stop, so the arrivals
 * screens can mark one whose time has moved a lot since (see services/eta-swing.ts). Kept in
 * localStorage so it survives opening Follow and coming back, and iOS reloading the app; each
 * vehicle is forgotten once it passes the stop, or when it is next listed on a later trip.
 */
@Injectable({ providedIn: 'root' })
export class EtaSwingService {
  private readonly storage = isPlatformBrowser(inject(PLATFORM_ID)) ? browserStorage() : nullStorage();

  readonly baselines = signal<SwingBaselines>(parseSwingBaselines(this.storage.get(ETA_SWING_KEY)));

  /** Notes what a refresh at `stopKey` (`bus:<stpid>` or `train:<mapid>`) lists. */
  observe(stopKey: string, arrivals: readonly SwingArrival[], now = Date.now()): void {
    const current = this.baselines();
    const next = observeArrivals(current, stopKey, arrivals, now);
    if (next !== current) {
      this.baselines.set(next);
      this.storage.set(ETA_SWING_KEY, serializeSwingBaselines(next));
    }
  }
}
