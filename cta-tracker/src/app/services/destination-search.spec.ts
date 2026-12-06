import { describe, expect, it } from 'vitest';
import { normalizeForSearch, searchDestinations } from './destination-search';

const stops = [
  { id: '1926', name: 'Clark & Addison' },
  { id: '1899', name: 'Clark & Division (Red Line)' },
  { id: '1917', name: 'Clark & Diversey' },
  { id: '1884', name: 'Dearborn & Randolph' },
  { id: '18412', name: 'Walton & Clark' },
  { id: '40450', name: '95th/Dan Ryan' }
];

const ids = (query: string) => searchDestinations(stops, query).map(stop => stop.id);

describe('normalizeForSearch', () => {
  it('drops case, accents and punctuation and spells out &', () => {
    expect(normalizeForSearch('  Clark & Division (Red Line) ')).toBe('clark and division red line');
    expect(normalizeForSearch('Cermak-Chinatown')).toBe('cermak chinatown');
    expect(normalizeForSearch('Peña')).toBe('pena');
  });
});

describe('searchDestinations', () => {
  it('returns the list unchanged for an empty query', () => {
    expect(ids('')).toEqual(stops.map(stop => stop.id));
    expect(ids('  - ')).toEqual(stops.map(stop => stop.id));
  });

  it('matches word starts in any order', () => {
    expect(ids('div')).toEqual(['1899', '1917']);
    expect(ids('div clark')).toEqual(['1899', '1917']);
    expect(ids('clark div')).toEqual(['1899', '1917']);
    expect(ids('95')).toEqual(['40450']);
    expect(ids('ryan')).toEqual(['40450']);
  });

  it('ignores punctuation the rider types or skips', () => {
    expect(ids('clark & addison')).toEqual(['1926']);
    expect(ids('clark addison')).toEqual(['1926']);
    expect(ids('95th/dan')).toEqual(['40450']);
  });

  it('puts names that start with the query first, then keeps the list order', () => {
    expect(ids('clark')).toEqual(['1926', '1899', '1917', '18412']);
    expect(ids('walton clark')).toEqual(['18412']);
  });

  it('falls back to a match inside a word', () => {
    expect(ids('ivers')).toEqual(['1917']);
  });

  it('finds nothing when a word is missing', () => {
    expect(ids('clark halsted')).toEqual([]);
  });
});
