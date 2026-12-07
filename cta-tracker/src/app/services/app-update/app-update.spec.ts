import { describe, expect, it } from 'vitest';
import { SWITCH_WINDOW_MS, isServiceWorkerCache, settleWithin, switchNow } from './app-update';

describe('switchNow', () => {
  it('switches when the version is ready right after the app came to the screen', () => {
    expect(switchNow(1_000, 0)).toBe(true);
    expect(switchNow(SWITCH_WINDOW_MS, 0)).toBe(true);
  });

  it('waits when the version arrives while the app has been open a while', () => {
    expect(switchNow(SWITCH_WINDOW_MS + 1, 0)).toBe(false);
  });

  it('waits when the version was ready before the app last came back', () => {
    expect(switchNow(0, 5_000)).toBe(false);
  });
});

describe('isServiceWorkerCache', () => {
  it('matches only the service worker caches', () => {
    expect(isServiceWorkerCache('ngsw:/:db:control')).toBe(true);
    expect(isServiceWorkerCache('ngsw:/:1:assets:app:cache')).toBe(true);
    expect(isServiceWorkerCache('my-cache')).toBe(false);
  });
});

describe('settleWithin', () => {
  it('gives the value when it comes in time', async () => {
    await expect(settleWithin(Promise.resolve(true), 50, false)).resolves.toBe(true);
  });

  it('gives the fallback when the promise rejects', async () => {
    await expect(settleWithin(Promise.reject(new Error('offline')), 50, false)).resolves.toBe(false);
  });

  it('gives the fallback when the promise takes too long', async () => {
    await expect(settleWithin(new Promise<boolean>(() => {}), 10, false)).resolves.toBe(false);
  });
});
