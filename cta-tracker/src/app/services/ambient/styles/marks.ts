// Small helpers the drawn styles share: a tile of marks that repeats without a seam. Angular-free.

import { Ink } from '../../texture/surface-texture';
import { svgImage } from '../../texture/seeded-random';

/** The marks' colour: white on the dark theme, black on the light one. */
export const inkColour = (ink: Ink) => (ink === 'light' ? '#fff' : '#000');

/** A number rounded for an SVG path: one decimal is far finer than a screen pixel at these alphas. */
export const n = (value: number) => +value.toFixed(1);

/**
 * A square tile of marks as a CSS image that repeats without a seam. The marks are drawn once and
 * placed nine times, shifted by a tile each way, so a mark that runs off one edge comes back in on
 * the opposite one. `marks` is SVG content in tile coordinates, stroked and filled by `currentColor`.
 */
export function markTile(size: number, marks: string, alpha: number, ink: Ink): string {
  if (alpha <= 0.002 || !marks) {
    return '';
  }
  const uses: string[] = [];
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      uses.push(`<use href='#m' x='${dx}' y='${dy}'/>`);
    }
  }
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' color='${inkColour(ink)}'>`
    + `<defs><g id='m' fill='none' stroke='currentColor' stroke-linecap='round' stroke-linejoin='round'>${marks}</g></defs>`
    + `<g opacity='${alpha.toFixed(3)}'>${uses.join('')}</g></svg>`
  );
}
