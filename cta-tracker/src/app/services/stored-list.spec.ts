import { describe, expect, it } from 'vitest';
import { Observable, of, throwError } from 'rxjs';
import { LIST_REFRESH_MS, ListStorage, savedAtKey, storedList } from './stored-list';

interface List { items: string[]; error?: string }

const NOW = Date.UTC(2026, 11, 6, 22, 0);

function memoryStorage(entries: Record<string, string> = {}): ListStorage & { data: Record<string, string> } {
  const data = { ...entries };
  return {
    data,
    getItem: key => data[key] ?? null,
    setItem: (key, value) => { data[key] = value; }
  };
}

function setup(entries: Record<string, string>, answer: Observable<List> = of({ items: ['fresh'] })) {
  const storage = memoryStorage(entries);
  let calls = 0;
  const result: List[] = [];
  storedList<List>({
    key: 'busroutes',
    fetch: () => { calls++; return answer; },
    isValid: list => !list.error,
    storage,
    now: () => NOW
  }).subscribe(list => result.push(list));
  return { storage, result, calls: () => calls };
}

const savedList = JSON.stringify({ items: ['saved'] });

describe('storedList', () => {
  it('fetches and saves with the time when nothing is saved', () => {
    const { storage, result, calls } = setup({});
    expect(result).toEqual([{ items: ['fresh'] }]);
    expect(calls()).toBe(1);
    expect(storage.data['busroutes']).toBe(JSON.stringify({ items: ['fresh'] }));
    expect(storage.data[savedAtKey('busroutes')]).toBe(String(NOW));
  });

  it('shows a list saved under a day ago without asking the network', () => {
    const { result, calls } = setup({ busroutes: savedList, [savedAtKey('busroutes')]: String(NOW - LIST_REFRESH_MS + 1000) });
    expect(result).toEqual([{ items: ['saved'] }]);
    expect(calls()).toBe(0);
  });

  it('shows a day-old list at once and saves a fresh one for next time', () => {
    const { storage, result, calls } = setup({ busroutes: savedList, [savedAtKey('busroutes')]: String(NOW - LIST_REFRESH_MS) });
    expect(result).toEqual([{ items: ['saved'] }]);
    expect(calls()).toBe(1);
    expect(storage.data['busroutes']).toBe(JSON.stringify({ items: ['fresh'] }));
    expect(storage.data[savedAtKey('busroutes')]).toBe(String(NOW));
  });

  it('treats a list saved before dates were kept as old', () => {
    const { result, calls } = setup({ busroutes: savedList });
    expect(result).toEqual([{ items: ['saved'] }]);
    expect(calls()).toBe(1);
  });

  it('keeps the saved list when the refresh fails or answers with an error', () => {
    const old = String(NOW - 2 * LIST_REFRESH_MS);
    const failed = setup({ busroutes: savedList, [savedAtKey('busroutes')]: old }, throwError(() => new Error('offline')));
    expect(failed.result).toEqual([{ items: ['saved'] }]);
    expect(failed.storage.data['busroutes']).toBe(savedList);
    expect(failed.storage.data[savedAtKey('busroutes')]).toBe(old);

    const errored = setup({ busroutes: savedList, [savedAtKey('busroutes')]: old }, of({ items: [], error: 'No data' }));
    expect(errored.storage.data['busroutes']).toBe(savedList);
  });

  it('ignores a saved copy that is not valid JSON', () => {
    const { result, calls } = setup({ busroutes: '{not json' });
    expect(result).toEqual([{ items: ['fresh'] }]);
    expect(calls()).toBe(1);
  });

  it('goes to the network when told not to use the saved copy', () => {
    const storage = memoryStorage({ busroutes: savedList, [savedAtKey('busroutes')]: String(NOW) });
    const result: List[] = [];
    storedList<List>({
      key: 'busroutes', fetch: () => of({ items: ['fresh'] }), isValid: () => true,
      useSaved: false, storage, now: () => NOW
    }).subscribe(list => result.push(list));
    expect(result).toEqual([{ items: ['fresh'] }]);
  });
});
