// The art the arrivals screens draw from: public-domain works from the Art Institute of Chicago,
// gathered ahead of time by scripts/build-art-catalog.mjs into assets/art/catalog.json. The app
// never searches the museum's API; it reads this file and loads images. Angular-free so it is
// unit-testable.

export const ART_CATALOG_URL = 'assets/art/catalog.json';

export interface Artwork {
  id: number;
  title: string;
  artist: string | null;
  date: string | null;
  /** IIIF image id; see `artworkImageUrl`. */
  imageId: string;
  width: number;
  height: number;
  /** The museum's own description of the image, used as alt text. */
  alt: string;
  /** A few-pixel GIF data URI to show while the image loads. */
  lqip: string;
  /** One notable colour the museum tagged. Not always the dominant one. */
  color: { h: number; s: number; l: number };
}

export interface ArtCatalog {
  /** Credit line for the caption. */
  source: string;
  iiifUrl: string;
  works: Record<string, Artwork>;
  /** Artwork ids per train line code (`rt`: Red, Blue, Brn, G, Org, P, Pink, Y), matched by hue. */
  lines: Record<string, number[]>;
  /** Works made in or about Chicago. Buses have no line colour to match. */
  bus: number[];
  /** Hand-curated works tied to one stop: train station mapid or bus stpid to artwork id. */
  places: { train: Record<string, number>; bus: Record<string, number> };
}

function isArtwork(value: unknown): value is Artwork {
  const work = value as Artwork;
  return !!work && typeof work.id === 'number' && typeof work.title === 'string' && !!work.title
    && typeof work.imageId === 'string' && !!work.imageId
    && typeof work.alt === 'string' && typeof work.lqip === 'string'
    && work.width > 0 && work.height > 0
    && !!work.color && [work.color.h, work.color.s, work.color.l].every(n => typeof n === 'number');
}

function knownIds(ids: unknown, works: Record<string, Artwork>): number[] {
  return Array.isArray(ids) ? ids.filter(id => typeof id === 'number' && !!works[id]) : [];
}

function knownPlaces(places: unknown, works: Record<string, Artwork>): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [stopId, id] of Object.entries(places ?? {})) {
    if (typeof id === 'number' && works[id]) {
      result[stopId] = id;
    }
  }
  return result;
}

/**
 * Reads a fetched catalog, dropping anything malformed and any id that points at no work, so the
 * picker can trust what it is handed. Returns null when there is nothing usable; art is a side
 * channel and must never throw into an arrivals screen.
 */
export function parseArtCatalog(raw: unknown): ArtCatalog | null {
  try {
    const input = raw as Partial<ArtCatalog> | null;
    if (!input || typeof input !== 'object' || typeof input.iiifUrl !== 'string' || !input.works) {
      return null;
    }
    const works: Record<string, Artwork> = {};
    for (const [id, work] of Object.entries(input.works)) {
      if (isArtwork(work) && String(work.id) === id) {
        works[id] = work;
      }
    }
    const lines: Record<string, number[]> = {};
    for (const [line, ids] of Object.entries(input.lines ?? {})) {
      const known = knownIds(ids, works);
      if (known.length) {
        lines[line] = known;
      }
    }
    const catalog: ArtCatalog = {
      source: typeof input.source === 'string' ? input.source : '',
      iiifUrl: input.iiifUrl,
      works,
      lines,
      bus: knownIds(input.bus, works),
      places: {
        train: knownPlaces(input.places?.train, works),
        bus: knownPlaces(input.places?.bus, works)
      }
    };
    return Object.keys(works).length ? catalog : null;
  } catch {
    return null;
  }
}

/**
 * Widths the museum's image server keeps cached. Other sizes work but are rendered on demand, so
 * the hung picture (200 and 400) and the gallery view (843) stick to these.
 */
export type ArtImageWidth = 200 | 400 | 843;

export function artworkImageUrl(catalog: ArtCatalog, work: Artwork, width: ArtImageWidth): string {
  return `${catalog.iiifUrl}/${work.imageId}/full/${width},/0/default.jpg`;
}

/** "Claude Monet, 1906", with whichever half is known. */
export function artworkByline(work: Artwork): string {
  return [work.artist, work.date].filter(Boolean).join(', ');
}

/** The work's page on the museum's site. */
export function artworkPageUrl(work: Artwork): string {
  return `https://www.artic.edu/artworks/${work.id}`;
}
