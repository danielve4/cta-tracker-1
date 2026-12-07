/**
 * When the app should switch to a new version, kept free of Angular so it is unit-tested.
 *
 * Angular's service worker only looks for a new version when the app is opened fresh, and once it
 * has one it keeps serving the old version until the app is opened fresh again. An installed iOS
 * app is usually resumed from memory rather than opened fresh, which is why a release used to take
 * several closes to show up. `AppUpdateService` also looks whenever the app comes back to the
 * screen, and these rules decide when it may reload onto what it finds.
 */

/** A new version that is ready this soon after the app came to the screen is switched to at once. */
export const SWITCH_WINDOW_MS = 10_000;

/** How long the Force Refresh button waits for the update check before going ahead anyway. */
export const FORCE_CHECK_TIMEOUT_MS = 8_000;

/**
 * Whether a version that became ready at `readyAtMs` may reload the app now. Only right after the
 * app was opened or brought back, while the rider is still getting their bearings; a version that
 * arrives later waits for the next time the app comes back, so a reload never lands mid-glance.
 */
export function switchNow(readyAtMs: number, shownAtMs: number): boolean {
  return readyAtMs >= shownAtMs && readyAtMs - shownAtMs <= SWITCH_WINDOW_MS;
}

/**
 * The caches Angular's service worker keeps (`ngsw:` plus the app's scope). Force Refresh deletes
 * only these, so the browser fetches the app again; nothing else the browser keeps is touched.
 */
export function isServiceWorkerCache(name: string): boolean {
  return name.startsWith('ngsw:');
}

/** `promise`'s value, or `fallback` if it rejects or takes longer than `ms`. */
export function settleWithin<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>(resolve => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(fallback); }
    );
  });
}
