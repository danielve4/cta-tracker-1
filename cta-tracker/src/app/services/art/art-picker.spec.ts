import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ArtCatalog, Artwork, artworkByline, artworkImageUrl, artworkPageUrl, parseArtCatalog
} from './art-catalog';
import { dayNumber, hashStopId, pickArtwork } from './art-picker';
import { TRAIN_LINE_CSS_MAP } from '../../trainResponse';

function work(id: number, overrides: Partial<Artwork> = {}): Artwork {
  return {
    id, title: `Work ${id}`, artist: 'Artist', date: '1900', imageId: `image-${id}`,
    width: 800, height: 600, alt: 'A picture.', lqip: 'data:image/gif;base64,AAAA',
    color: { h: 0, s: 50, l: 50 },
    ...overrides
  };
}

function catalog(overrides: Partial<ArtCatalog> = {}): ArtCatalog {
  const works: Record<string, Artwork> = {};
  for (const id of [1, 2, 3, 4, 5, 6, 7]) {
    works[id] = work(id);
  }
  return {
    source: 'Art Institute of Chicago', iiifUrl: 'https://www.artic.edu/iiif/2', works,
    lines: { Red: [1, 2, 3], Blue: [4] },
    bus: [5, 6],
    places: { train: { '40730': 7 }, bus: { '1234': 7 } },
    ...overrides
  };
}

const DAY = new Date(2026, 11, 2, 8, 30);
const NEXT_DAY = new Date(2026, 11, 3, 8, 30);

describe('pickArtwork', () => {
  it('returns nothing without a catalog or a stop id', () => {
    expect(pickArtwork(null, { kind: 'train', line: 'Red', stopId: '41450' }, DAY)).toBeNull();
    expect(pickArtwork(catalog(), { kind: 'train', line: 'Red', stopId: '' }, DAY)).toBeNull();
  });

  it('prefers a place match over the line pool', () => {
    const pick = pickArtwork(catalog(), { kind: 'train', line: 'Red', stopId: '40730' }, DAY);
    expect(pick).toEqual({ work: work(7), reason: 'place' });
  });

  it('keeps train and bus place matches apart', () => {
    // 40730 is a place match for trains only; as a bus stop id it means nothing.
    const pick = pickArtwork(catalog(), { kind: 'bus', stopId: '40730' }, DAY);
    expect(pick?.reason).toBe('city');
    expect(pickArtwork(catalog(), { kind: 'bus', stopId: '1234' }, DAY)?.reason).toBe('place');
  });

  it('draws a train stop from its own line pool', () => {
    const pick = pickArtwork(catalog(), { kind: 'train', line: 'Red', stopId: '41450' }, DAY);
    expect(pick?.reason).toBe('line');
    expect([1, 2, 3]).toContain(pick?.work.id);
    expect(pickArtwork(catalog(), { kind: 'train', line: 'Blue', stopId: '41450' }, DAY)?.work.id).toBe(4);
  });

  it('draws a bus stop from the Chicago pool', () => {
    const pick = pickArtwork(catalog(), { kind: 'bus', stopId: '5678' }, DAY);
    expect(pick?.reason).toBe('city');
    expect([5, 6]).toContain(pick?.work.id);
  });

  it('returns nothing for a line with no pool', () => {
    expect(pickArtwork(catalog(), { kind: 'train', line: 'Y', stopId: '40140' }, DAY)).toBeNull();
    expect(pickArtwork(catalog({ bus: [] }), { kind: 'bus', stopId: '5678' }, DAY)).toBeNull();
  });

  it('holds still through a day, whatever the time', () => {
    const stop = { kind: 'train', line: 'Red', stopId: '41450' } as const;
    const morning = pickArtwork(catalog(), stop, new Date(2026, 11, 2, 0, 0, 1));
    const night = pickArtwork(catalog(), stop, new Date(2026, 11, 2, 23, 59, 59));
    expect(night).toEqual(morning);
  });

  it('moves on by one each day and comes back around', () => {
    const stop = { kind: 'train', line: 'Red', stopId: '41450' } as const;
    const ids = [0, 1, 2, 3].map(offset =>
      pickArtwork(catalog(), stop, new Date(2026, 11, 2 + offset))?.work.id);
    expect(new Set(ids.slice(0, 3)).size).toBe(3);
    expect(ids[3]).toBe(ids[0]);
    expect(pickArtwork(catalog(), stop, NEXT_DAY)?.work.id).toBe(ids[1]);
  });

  it('gives stops on one line different pieces on the same day', () => {
    const pool = Array.from({ length: 12 }, (_, i) => i + 1);
    const works: Record<string, Artwork> = {};
    pool.forEach(id => works[id] = work(id));
    const big = catalog({ works, lines: { Red: pool } });
    // Consecutive Red Line mapids: a plain modulo of the id would walk the pool in step with them.
    const stops = ['40900', '41190', '40100', '41300', '40760', '40880', '41380', '40340'];
    const ids = stops.map(stopId => pickArtwork(big, { kind: 'train', line: 'Red', stopId }, DAY)?.work.id);
    expect(new Set(ids).size).toBeGreaterThanOrEqual(5);
  });
});

describe('hashStopId and dayNumber', () => {
  it('hashes to an unsigned integer, stable for the same id', () => {
    expect(hashStopId('40730')).toBe(hashStopId('40730'));
    expect(hashStopId('40730')).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(hashStopId('40730'))).toBe(true);
    expect(hashStopId('40730')).not.toBe(hashStopId('40731'));
  });

  it('counts calendar days on the device clock', () => {
    expect(dayNumber(NEXT_DAY) - dayNumber(DAY)).toBe(1);
    expect(dayNumber(new Date(2026, 11, 2, 23, 59))).toBe(dayNumber(new Date(2026, 11, 2, 0, 0)));
    // Across the spring-forward night, when the local day is 23 hours long.
    expect(dayNumber(new Date(2026, 2, 9)) - dayNumber(new Date(2026, 2, 8))).toBe(1);
  });
});

describe('parseArtCatalog', () => {
  it('accepts a well-formed catalog unchanged', () => {
    expect(parseArtCatalog(catalog())).toEqual(catalog());
  });

  it('returns null for anything that is not a catalog', () => {
    for (const raw of [null, undefined, 'nope', 42, {}, { iiifUrl: 'x' }, { iiifUrl: 'x', works: {} }]) {
      expect(parseArtCatalog(raw)).toBeNull();
    }
  });

  it('drops malformed works and every reference to them', () => {
    const raw = catalog();
    (raw.works['2'] as Partial<Artwork>).imageId = '';
    delete raw.works['7'];
    const parsed = parseArtCatalog(raw);
    expect(parsed?.works['2']).toBeUndefined();
    expect(parsed?.lines['Red']).toEqual([1, 3]);
    expect(parsed?.places).toEqual({ train: {}, bus: {} });
  });

  it('drops a line whose pool ends up empty', () => {
    const raw = catalog({ lines: { Red: [1], Blue: [99] } });
    expect(Object.keys(parseArtCatalog(raw)?.lines ?? {})).toEqual(['Red']);
  });

  it('tolerates missing pools and places', () => {
    const { works, iiifUrl } = catalog();
    expect(parseArtCatalog({ works, iiifUrl })).toEqual({
      source: '', iiifUrl, works, lines: {}, bus: [], places: { train: {}, bus: {} }
    });
  });
});

describe('artwork wording and links', () => {
  it('builds an image URL at a cached width', () => {
    expect(artworkImageUrl(catalog(), work(1), 843))
      .toBe('https://www.artic.edu/iiif/2/image-1/full/843,/0/default.jpg');
  });

  it('writes the byline from whichever half is known', () => {
    expect(artworkByline(work(1))).toBe('Artist, 1900');
    expect(artworkByline(work(1, { artist: null }))).toBe('1900');
    expect(artworkByline(work(1, { date: null }))).toBe('Artist');
    expect(artworkByline(work(1, { artist: null, date: null }))).toBe('');
  });

  it('links to the museum page', () => {
    expect(artworkPageUrl(work(27992))).toBe('https://www.artic.edu/artworks/27992');
  });
});

// The file the app actually ships. Rebuilt by `npm run art:catalog`; this catches a bad run.
describe('the shipped catalog', () => {
  const raw = JSON.parse(readFileSync(new URL('../../../assets/art/catalog.json', import.meta.url), 'utf8'));
  const shipped = parseArtCatalog(raw);

  it('parses without losing anything', () => {
    expect(shipped).toEqual(raw);
  });

  it('has a pool for every train line the app knows', () => {
    for (const line of Object.keys(TRAIN_LINE_CSS_MAP)) {
      expect(shipped?.lines[line]?.length, line).toBeGreaterThanOrEqual(6);
    }
  });

  it('has a bus pool and place matches', () => {
    expect(shipped?.bus.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(shipped?.places.train ?? {}).length).toBeGreaterThan(0);
  });

  it('gives every work alt text and a placeholder', () => {
    for (const item of Object.values(shipped?.works ?? {})) {
      expect(item.alt.length, String(item.id)).toBeGreaterThan(0);
      expect(item.lqip.startsWith('data:image/'), String(item.id)).toBe(true);
    }
  });
});
