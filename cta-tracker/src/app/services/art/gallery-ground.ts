// Everything an arrivals screen binds to make its room: the wall's colour, the two generated
// surfaces and the stroke under the stop's name. Angular-free so it is unit-testable.
//
// One call per stop, artwork and theme. The surfaces are seeded by the stop, so a stop keeps its
// own plaster and linen from day to day while the wall's colour follows that day's piece.

import { Artwork } from './art-catalog';
import { GalleryTheme, wallPaint } from './art-paint';
import { brushStroke } from '../texture/brush-stroke';
import { seedFrom } from '../texture/seeded-random';
import { surfacesFor } from '../texture/surface-texture';

/** Width over height of the stroke under the stop's name... */
export const TITLE_MARK_ASPECT = 15;
/** ...and of the one under a countdown. */
export const ROW_MARK_ASPECT = 7;

export interface GalleryGround {
  /** A CSS colour. */
  wall: string;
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
  return {
    wall: wallPaint(work, theme),
    ...surfacesFor(seed, theme),
    // The name is certain, so it gets a fully loaded brush.
    titleMark: brushStroke({ seed, load: 1, aspect: TITLE_MARK_ASPECT })
  };
}
