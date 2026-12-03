// What an artwork lends the arrivals screen besides itself: a wash behind the stop header and, for
// buses, the screen's colour. Angular-free so it is unit-testable.

import { Artwork } from './art-catalog';

/** Below this the museum's colour tag is a grey; most of the Chicago pool is stone and ironwork. */
export const MIN_TINT_SATURATION = 20;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * A colour for a bus screen, taken from its artwork, or null when the work is too grey to lend
 * one and the screen should keep its own. Buses have no line colour, so where a train picks art
 * to match its line, a bus takes its colour from the art.
 *
 * It is used as paint (the brushstrokes under the stop's name and the countdowns), so lightness
 * is held to a band that still shows against both the dark and the light theme.
 */
export function artTint(work: Artwork | null | undefined): string | null {
  if (!work || work.color.s < MIN_TINT_SATURATION) {
    return null;
  }
  const { h, s, l } = work.color;
  return `hsl(${Math.round(h)} ${Math.round(clamp(s, 35, 70))}% ${Math.round(clamp(l, 32, 46))}%)`;
}

/**
 * The work's few-pixel placeholder as a CSS image, for the header wash. Stretched across the
 * header it is already a blur, so the wash costs no request. Only a data URI is ever returned:
 * this string goes straight into a style binding.
 */
export function artWash(work: Artwork | null | undefined): string | null {
  return work && /^data:image\/(gif|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(work.lqip)
    ? `url("${work.lqip}")`
    : null;
}
