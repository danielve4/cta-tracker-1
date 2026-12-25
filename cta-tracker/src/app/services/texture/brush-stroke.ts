// The mark under the stop's name, drawn rather than shipped. Angular-free so it is unit-testable.
//
// A stroke is a bundle of bristle bands, each with its own start, end, thickness and dry gaps,
// so no two are alike. Two things drive it:
//
//   seed  which stroke this is. It comes from the stop, so a stop keeps its stroke.
//   load  how much paint is on the brush: a loaded one covers, a dry one drags with the bristles
//         showing.
//
// It returns a CSS image for use as a mask, so the colour stays in the stylesheet.

import { seededRandom, svgImage } from './seeded-random';

/** Height of the drawing in its own units. The width follows from the aspect. */
const HEIGHT = 24;
const BANDS = 7;
/** The paint keeps this far from the box's edge, so the displacement filter never clips it. */
const PAD_X = 3;
const PAD_Y = 3.5;

export interface StrokeOptions {
  seed: number;
  /** 0 to 1. Values outside are clamped. */
  load: number;
  /** Width over height of the box the mask is stretched across. */
  aspect: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10) / 10;

/** One bristle's run of paint, as a closed outline with wavering edges and tapered ends. */
function bandPath(
  random: () => number, from: number, to: number, centre: (x: number) => number, thickness: number
): string {
  const length = to - from;
  const steps = Math.max(2, Math.round(length / 9));
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = from + length * t;
    // Thin at both ends, where the bristle lands and lifts.
    const taper = Math.min(1, Math.min(t, 1 - t) * steps * 0.9 + 0.25);
    const half = (thickness / 2) * taper * (0.85 + random() * 0.3);
    const y = centre(x) + (random() - 0.5) * 0.5;
    top.push(`${round(x)} ${round(y - half)}`);
    bottom.unshift(`${round(x)} ${round(y + half)}`);
  }
  return `M${top.join('L')}L${bottom.join('L')}Z`;
}

/** The outlines of one brushstroke, in a box `HEIGHT * aspect` wide and `HEIGHT` tall. */
export function strokePaths(options: StrokeOptions): string[] {
  const random = seededRandom(options.seed);
  const load = clamp(options.load, 0, 1);
  const width = HEIGHT * options.aspect;
  const dry = 1 - load;

  // The whole stroke leans and bows a little; a ruled line is the tell of a rectangle.
  const lean = (random() - 0.5) * 2.2;
  const bow = (random() - 0.5) * 2.6;
  const bandHeight = (HEIGHT - PAD_Y * 2) / BANDS;
  const paths: string[] = [];

  for (let band = 0; band < BANDS; band++) {
    // 0 for the middle bristles, 1 for the outermost, which carry the least paint.
    const edge = Math.abs(band - (BANDS - 1) / 2) / ((BANDS - 1) / 2);
    const baseY = PAD_Y + (band + 0.5) * bandHeight;
    const centre = (x: number) => {
      const t = x / width;
      return baseY + lean * (t - 0.5) + bow * Math.sin(Math.PI * t) * (0.4 + edge * 0.2);
    };
    // Loaded bristles overlap into one body; dry ones leave the ground showing between them.
    const thickness = bandHeight * (0.62 + load * 0.95) * (0.85 + random() * 0.3);

    const from = PAD_X + random() * width * 0.035 + edge * random() * width * 0.03;
    // The trailing end is where the brush runs out, more so the less it carried.
    const ragged = random() * width * (0.04 + dry * 0.16) + edge * random() * width * 0.06;
    const to = width - PAD_X - ragged;

    // Dry gaps, placed toward the trailing end. A loaded stroke has none.
    const gaps: Array<[number, number]> = [];
    const gapCount = Math.floor(dry * 2.6 + random() * dry * 1.8);
    for (let i = 0; i < gapCount; i++) {
      const at = from + (to - from) * (0.3 + 0.65 * Math.sqrt(random()));
      const size = width * (0.02 + random() * 0.06) * (0.6 + dry);
      gaps.push([at, at + size]);
    }
    gaps.sort((a, b) => a[0] - b[0]);

    let cursor = from;
    for (const [start, end] of gaps) {
      if (start - cursor > 4) {
        paths.push(bandPath(random, cursor, start, centre, thickness));
      }
      cursor = Math.max(cursor, end);
    }
    if (to - cursor > 4) {
      paths.push(bandPath(random, cursor, to, centre, thickness));
    }
  }
  return paths;
}

/** A brushstroke as a CSS mask image. */
export function brushStroke(options: StrokeOptions): string {
  const width = round(HEIGHT * options.aspect);
  // Roughens the outlines; stretched along the stroke so the long edges waver and the ends fray.
  const roughen = `<filter id='r' x='-5%' y='-20%' width='110%' height='140%'>`
    + `<feTurbulence type='fractalNoise' baseFrequency='.05 .32' numOctaves='2' seed='${options.seed % 997}'/>`
    + `<feDisplacementMap in='SourceGraphic' scale='2.4' xChannelSelector='R' yChannelSelector='G'/></filter>`;
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${HEIGHT}' preserveAspectRatio='none'>`
    + `${roughen}<path filter='url(#r)' d='${strokePaths(options).join('')}'/></svg>`
  );
}
