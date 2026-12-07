// Everything an arrivals screen binds to make its room: the wall's colour, the two generated
// surfaces and the stroke under the stop's name. Angular-free so it is unit-testable.
//
// One call per stop, artwork and theme. The surfaces are seeded by the stop, so a stop keeps its
// own plaster and linen from day to day while the wall's colour follows that day's piece.

import { Artwork } from './art-catalog';
import { GalleryTheme, Rgb, cssRgb, wallColour } from './art-paint';
import { brushStroke } from '../texture/brush-stroke';
import { seedFrom } from '../texture/seeded-random';
import { PLASTER_COVER, surfacesFor } from '../texture/surface-texture';

/** Width over height of the stroke under the stop's name... */
export const TITLE_MARK_ASPECT = 15;
/** ...and of the one under a countdown. */
export const ROW_MARK_ASPECT = 7;

export interface GalleryGround {
  /** A CSS colour. */
  wall: string;
  /** The wall as it reads through its plaster, one flat colour: what iOS Safari paints its bars with. */
  wallSeen: string;
  /** CSS images, tiled. */
  plaster: string;
  linen: string;
  /** A CSS mask image. */
  titleMark: string;
}

export function galleryGround(
  stopKey: string, work: Artwork | null | undefined, theme: GalleryTheme
): GalleryGround {
  const seed = seedFrom(stopKey);
  const wall = wallColour(work, theme);
  return {
    wall: cssRgb(wall),
    wallSeen: cssRgb(wallThroughPlaster(wall, theme)),
    ...surfacesFor(seed, theme),
    // The name is certain, so it gets a fully loaded brush.
    titleMark: brushStroke({ seed, load: 1, aspect: TITLE_MARK_ASPECT })
  };
}

/**
 * The wall under its plaster as one flat colour: the paint with the plaster's average coat of ink
 * (black on the light theme, white on the dark) laid over it.
 */
export function wallThroughPlaster(wall: Rgb, theme: GalleryTheme, strength = 1): Rgb {
  const marks = theme === 'dark' ? 'light' : 'dark';
  const cover = PLASTER_COVER[marks] * strength;
  const ink = marks === 'light' ? 255 : 0;
  const mix = (c: number) => Math.round(c * (1 - cover) + ink * cover);
  return { r: mix(wall.r), g: mix(wall.g), b: mix(wall.b) };
}
