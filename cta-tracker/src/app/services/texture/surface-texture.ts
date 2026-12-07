// The two surfaces of the arrivals screens, generated per stop: the plaster of the wall and the
// linen of the sheets the arrivals are listed on. Angular-free so it is unit-testable.
//
// Each is a small SVG whose noise the browser computes from a seed, so nothing is downloaded and
// every stop has its own wall and its own cloth. They are marks only (white on a dark ground,
// black on a light one) at low alpha; the colour underneath belongs to the stylesheet.

import { seededRandom, svgImage } from './seeded-random';

/** Which way the marks go: light marks for a dark ground, dark marks for a light one. */
export type Ink = 'light' | 'dark';

const ink = (value: Ink) => (value === 'light' ? 1 : 0);

/** Seeds are kept small: some renderers read `seed` as a float and lose large integers. */
const noiseSeed = (random: () => number) => Math.floor(random() * 9000) + 1;

/**
 * How much of the wall the plaster's marks cover on average, as the alpha of one flat coat of their
 * ink. Worked out from the two alpha ramps below over the noise's spread (fractal noise centred on
 * 0.5, about 0.12 either side), and a little under what a screenshot shows rather than over it.
 * iOS Safari fills the strips under its status bar and toolbar with the page's flat background
 * colour, so the arrivals screens give it the wall as seen through its plaster (`wallThroughPlaster`)
 * instead of the bare paint, which looks a shade off beside the textured wall.
 */
export const PLASTER_COVER: Record<Ink, number> = { dark: 0.069, light: 0.062 };

/**
 * Painted plaster: fine grain over slow mottling, the unevenness of a wall rolled by hand.
 * The tile is taller than it is wide so the mottling does not repeat on a square grid.
 */
export function plasterTexture(seed: number, value: Ink, strength = 1): string {
  const random = seededRandom(seed);
  const c = ink(value);
  // `strength` scales both alpha ramps, so a fainter coat (the ambient ground's) covers less in proportion.
  const ramp = (scale: number, offset: number) => `${+(scale * strength).toFixed(3)} ${+(offset * strength).toFixed(4)}`;
  const grainAlpha = value === 'light' ? ramp(0.42, -0.165) : ramp(0.4, -0.155);
  // The mottling is barely there: enough that the wall is not one flat fill, not enough to read as marble.
  const mottleAlpha = value === 'light' ? ramp(0.22, -0.095) : ramp(0.16, -0.07);
  const width = 320;
  const height = 420;
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>`
    + `<filter id='g' x='0' y='0' width='100%' height='100%'>`
    + `<feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' seed='${noiseSeed(random)}' stitchTiles='stitch'/>`
    + `<feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 ${grainAlpha}'/></filter>`
    + `<filter id='m' x='0' y='0' width='100%' height='100%'>`
    + `<feTurbulence type='fractalNoise' baseFrequency='.009 .013' numOctaves='3' seed='${noiseSeed(random)}' stitchTiles='stitch'/>`
    + `<feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 ${mottleAlpha}'/></filter>`
    + `<rect width='${width}' height='${height}' filter='url(#m)'/>`
    + `<rect width='${width}' height='${height}' filter='url(#g)'/></svg>`
  );
}

/**
 * Linen: two layers of noise stretched hard in opposite directions, one for the weft and one for
 * the warp. Along a thread the noise changes slowly, so threads thicken and thin (slubs) the way
 * spun flax does, which a repeating grid never can.
 */
export function linenTexture(seed: number, value: Ink): string {
  const random = seededRandom(seed ^ 0x9e3779b9);
  const c = ink(value);
  // Thread pitch varies a little from one stop's cloth to the next.
  const pitch = (0.72 + random() * 0.12).toFixed(3);
  const run = (0.016 + random() * 0.008).toFixed(4);
  // Kept faint. Text sits on this, and a weave strong enough to notice is strong enough to get in its way.
  const alpha = value === 'light' ? '.28 -.124' : '.24 -.106';
  const size = 220;
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>`
    + `<filter id='l' x='0' y='0' width='100%' height='100%'>`
    + `<feTurbulence type='fractalNoise' baseFrequency='${run} ${pitch}' numOctaves='2' seed='${noiseSeed(random)}' stitchTiles='stitch' result='weft'/>`
    + `<feTurbulence type='fractalNoise' baseFrequency='${pitch} ${run}' numOctaves='2' seed='${noiseSeed(random)}' stitchTiles='stitch' result='warp'/>`
    + `<feComposite in='weft' in2='warp' operator='arithmetic' k1='0' k2='.5' k3='.5' k4='0'/>`
    + `<feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 ${alpha}'/></filter>`
    + `<rect width='${size}' height='${size}' filter='url(#l)'/></svg>`
  );
}

export interface Surfaces {
  plaster: string;
  linen: string;
}

/** Both surfaces for one stop on one theme. */
export function surfacesFor(seed: number, theme: 'dark' | 'light'): Surfaces {
  const value: Ink = theme === 'dark' ? 'light' : 'dark';
  return { plaster: plasterTexture(seed, value), linen: linenTexture(seed, value) };
}
