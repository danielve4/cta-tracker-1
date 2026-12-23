// Turns a page's drawn tiles into bitmaps, once each. Browser-only.
//
// A drawn tile is an SVG, some of it noise the browser computes. As a repeating background it can be
// worked out again for every repeat, each time any part of the page is painted. As a bitmap it is
// worked out once and then only copied, so the page can wear weather and still paint cheaper than it
// did without. The bitmaps live in memory only and go with the page.

import type { AmbientLayer } from '../ambient/ambient';

interface Baked { image: string; size: string }

/** Drawn images to their bitmaps, least recently used first. */
const baked = new Map<string, Promise<Baked | null>>();
/** Room for the pages of both themes and a few screens. */
const KEEP = 24;

/** The drawn image inside `url("data:...")`, or null for a gradient. */
const drawnUrl = (image: string) => /^url\("(data:[^"]+)"\)$/.exec(image)?.[1] ?? null;

async function bakeTile(url: string): Promise<Baked> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { naturalWidth: w, naturalHeight: h } = image;
  // Whole steps only, so a tile's bitmap is never a fraction of a pixel off its size.
  const scale = Math.min(3, Math.max(1, Math.ceil(devicePixelRatio || 1)));
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done));
  // Safari counts a canvas's memory until it is collected; an empty one costs nothing.
  canvas.width = canvas.height = 0;
  if (!blob) {
    throw new Error('No bitmap');
  }
  return { image: `url("${URL.createObjectURL(blob)}")`, size: `${w}px ${h}px` };
}

/** The same layers with every drawn tile as its bitmap. One that cannot be baked stays drawn. */
export async function bakeLayers(layers: readonly AmbientLayer[]): Promise<AmbientLayer[]> {
  const done = await Promise.all(layers.map(async layer => {
    const url = drawnUrl(layer.image);
    if (!url) {
      return layer;
    }
    const known = baked.get(layer.image) ?? bakeTile(url).catch(() => null);
    baked.delete(layer.image);
    baked.set(layer.image, known);
    const tile = await known;
    return tile ? { ...layer, ...tile } : layer;
  }));
  for (const [image, old] of baked) {
    if (baked.size <= KEEP) {
      break;
    }
    baked.delete(image);
    void old.then(tile => tile && URL.revokeObjectURL(tile.image.slice(5, -2)));
  }
  return done;
}
