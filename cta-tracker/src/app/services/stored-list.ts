import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';

// Route, stop and station lists change rarely, so the app keeps a copy on the phone and shows it at
// once. Once a saved copy is a day old, the next time it is shown the app also fetches a fresh one
// in the background and saves it for next time, so a new route or stop shows up within a day
// without waiting on the network. Settings > Clear Cache still throws every copy away.
//
// Angular-free and unit-tested; BusService and TrainService pass in their HttpClient call.

/** How old a saved list may get before it is refreshed in the background: one day. */
export const LIST_REFRESH_MS = 24 * 60 * 60 * 1000;

/** The storage this needs; `localStorage` in the app, a stand-in in tests. */
export type ListStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface StoredListOptions<T> {
  /** The localStorage key the list is saved under. */
  key: string;
  /** The network call for a fresh copy. */
  fetch: () => Observable<T>;
  /** Whether an answer is worth saving (not an error). */
  isValid: (value: T) => boolean;
  /** False skips the saved copy and goes to the network, saving what comes back. */
  useSaved?: boolean;
  storage?: ListStorage;
  now?: () => number;
}

/**
 * The key that records when `key` was last saved. It leads with its own prefix so code that scans
 * keys by a list's prefix (the stop-view tracker reads every `busroutestops?` entry) never meets it.
 */
export function savedAtKey(key: string): string {
  return `savedAt:${key}`;
}

/**
 * The saved list if there is one, refreshed in the background once it is a day old; otherwise the
 * network's answer, saved for next time. A list saved before this existed has no date and counts
 * as old, so it refreshes the first time it is shown.
 */
export function storedList<T>(options: StoredListOptions<T>): Observable<T> {
  const storage = options.storage ?? localStorage;
  const now = options.now ?? Date.now;
  const save = (value: T) => {
    if (options.isValid(value)) {
      storage.setItem(options.key, JSON.stringify(value));
      storage.setItem(savedAtKey(options.key), String(now()));
    }
  };
  const fromNetwork = () => options.fetch().pipe(tap(save));

  const saved = options.useSaved === false ? null : readSaved<T>(storage, options.key);
  if (saved === null) {
    return fromNetwork();
  }
  const savedAt = Number(storage.getItem(savedAtKey(options.key)));
  if (!Number.isFinite(savedAt) || savedAt <= 0 || now() - savedAt >= LIST_REFRESH_MS) {
    // A failed refresh keeps the saved copy and tries again next time.
    fromNetwork().subscribe({ error: () => undefined });
  }
  return of(saved);
}

function readSaved<T>(storage: ListStorage, key: string): T | null {
  const raw = storage.getItem(key);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
