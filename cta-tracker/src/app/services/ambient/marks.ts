// Small helpers the drawn styles share: a tile of marks that repeats without a seam. Angular-free.

import { Ink } from '../texture/surface-texture';
import { svgImage } from '../texture/seeded-random';

/** The marks' colour: white on the dark theme, black on the light one. */
export const inkColour = (ink: Ink) => (ink === 'light' ? '#fff' : '#000');

/** A number rounded for an SVG path: one decimal is far finer than a screen pixel at these alphas. */
export const n = (value: number) => +value.toFixed(1);

/** What weather does to a tile's marks once they are drawn. All shares, 0 to 1; none of it moves the marks. */
export interface MarkFinish {
  /** Snow lying along the top of every stroke. */
  snow?: number;
  /** Rain running the strokes down the page, like wet ink. */
  wet?: number;
  /** Fog: the strokes go out of focus. */
  soft?: number;
}

/**
 * A square tile of marks as a CSS image that repeats without a seam. The marks are drawn once and
 * placed nine times, shifted by a tile each way, so a mark that runs off one edge comes back in on
 * the opposite one. `marks` is SVG content in tile coordinates, stroked and filled by `currentColor`.
 */
export function markTile(size: number, marks: string, alpha: number, ink: Ink, finish: MarkFinish = {}): string {
  if (alpha <= 0.002 || !marks) {
    return '';
  }
  const uses: string[] = [];
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      uses.push(`<use href='#m' x='${dx}' y='${dy}'/>`);
    }
  }
  const placed = uses.join('');
  const { snow = 0, wet = 0, soft = 0 } = finish;
  const filter = (id: string, content: string) =>
    `<filter id='${id}' filterUnits='userSpaceOnUse' x='-40' y='-40' width='${size + 80}' height='${size + 80}'>${content}</filter>`;
  const filters = (soft ? filter('f', `<feGaussianBlur stdDeviation='${n(soft * 1.6)}'/>`) : '')
    + (wet ? filter('w', `<feGaussianBlur stdDeviation='0.3 ${n(4 + wet * 5)}'/><feOffset dy='${n(5 + wet * 6)}'/>`) : '');
  // Snow is white on either theme, and thickest where the marks are, so it takes the month's share too.
  const snowAlpha = Math.min(0.95, alpha * snow * (ink === 'light' ? 2.4 : 8));
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' color='${inkColour(ink)}'>`
    + `<defs>${filters}<g id='m' fill='none' stroke='currentColor' stroke-linecap='round' stroke-linejoin='round'>${marks}</g></defs>`
    + (wet ? `<g opacity='${(alpha * (0.8 + wet)).toFixed(3)}' filter='url(#w)'>${placed}</g>` : '')
    + `<g opacity='${alpha.toFixed(3)}'${soft ? ` filter='url(#f)'` : ''}>${placed}</g>`
    + (snow ? `<g color='#fff' opacity='${snowAlpha.toFixed(3)}'><g transform='translate(0 -1)'>${placed}</g><g transform='translate(0 -1.8)'>${placed}</g></g>` : '')
    + `</svg>`
  );
}
