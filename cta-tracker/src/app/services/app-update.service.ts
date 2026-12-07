import { DestroyRef, Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { FORCE_CHECK_TIMEOUT_MS, isServiceWorkerCache, settleWithin, switchNow } from './app-update/app-update';

/**
 * Keeps the installed app on the newest release (see `app-update/app-update.ts` for why it did not
 * before). `start()` is called once from AppComponent in the browser; `forceRefresh()` backs the
 * Settings button.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly swUpdate = inject(SwUpdate);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);

  /** When the app last came to the screen (opened or brought back), on `performance.now()`. */
  private shownAt = 0;
  /** A downloaded version waiting for the next time the app comes back. */
  private pending = false;
  private started = false;

  start(): void {
    if (!this.isBrowser || !this.swUpdate.isEnabled || this.started) {
      return;
    }
    this.started = true;
    this.shownAt = performance.now();

    const ready = this.swUpdate.versionUpdates
      .pipe(filter((event): event is VersionReadyEvent => event.type === 'VERSION_READY'))
      .subscribe(() => {
        if (document.visibilityState === 'visible' && switchNow(performance.now(), this.shownAt)) {
          void this.switchToNewest();
        } else {
          this.pending = true;
        }
      });

    // The old version's files are gone from the server and the cache: the only way on is a reload.
    const broken = this.swUpdate.unrecoverable.subscribe(() => location.reload());

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      this.shownAt = performance.now();
      if (this.pending) {
        void this.switchToNewest();
      } else {
        // Answers through versionUpdates; a failed check (offline) just leaves things as they are.
        this.swUpdate.checkForUpdate().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    this.destroyRef.onDestroy(() => {
      ready.unsubscribe();
      broken.unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  /**
   * Loads the newest release however the app is stuck: asks the service worker for it, then
   * removes the service worker and its caches and reloads, so every file comes from the server.
   * Saved settings, favorites and lists in localStorage are left alone. The service worker
   * registers again on its own after the reload.
   */
  async forceRefresh(): Promise<void> {
    if (!this.isBrowser) {
      return;
    }
    if (this.swUpdate.isEnabled) {
      await settleWithin(this.swUpdate.checkForUpdate(), FORCE_CHECK_TIMEOUT_MS, false);
    }
    if ('serviceWorker' in navigator) {
      const registrations = await settleWithin(navigator.serviceWorker.getRegistrations(), FORCE_CHECK_TIMEOUT_MS, []);
      await Promise.all(registrations.map(registration => registration.unregister().catch(() => false)));
    }
    if ('caches' in globalThis) {
      const names = await settleWithin(caches.keys(), FORCE_CHECK_TIMEOUT_MS, [] as string[]);
      await Promise.all(names.filter(isServiceWorkerCache).map(name => caches.delete(name).catch(() => false)));
    }
    location.reload();
  }

  private async switchToNewest(): Promise<void> {
    this.pending = false;
    const activated = await this.swUpdate.activateUpdate().catch(() => false);
    if (activated) {
      location.reload();
    }
  }
}
