// The marks under the stop's name and under each countdown, drawn rather than shipped.
// Angular-free so it is unit-testable.
//
// A stroke is a bundle of bristle bands, each with its own start, end, thickness and dry gaps,
// so no two are alike. Two things drive it:
//
//   seed  which stroke this is. A train's comes from its run number, so it keeps its stroke from
//         the moment it is listed until it arrives.
//   load  how much paint is on the brush. A train that is close gets a loaded stroke; one that is
//         far off gets a dry drag with the bristles showing. The stroke fills in as it approaches.
//
// A scheduled run (timetable only, no live position) is not painted at all: it gets pencil
// hatching from `pencilHatch`.
//
// Both return a CSS image for use as a mask, so the colour stays in the stylesheet.

import { seedFrom, seededRandom, svgImage } from './seeded-random';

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

/** The brush loads this far out and beyond are all the same dry drag. */
export const DRY_AT_MINUTES = 24;
export const MIN_LOAD = 0.2;
const LOAD_STEPS = 8;

/**
 * How loaded a train's stroke is for its wait. Stepped, so the stroke is redrawn a handful of
 * times on the way in and not on every tick. `null` is a wait nobody knows (a bus's "DLY").
 */
export function strokeLoad(minutes: number | null): number {
  if (minutes === null || isNaN(minutes)) {
    return 0.5;
  }
  if (minutes <= 1) {
    return 1;
  }
  const load = 1 - (minutes - 1) / (DRY_AT_MINUTES - 1);
  return clamp(Math.round(load * LOAD_STEPS) / LOAD_STEPS, MIN_LOAD, 1);
}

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

export interface HatchOptions {
  seed: number;
  aspect: number;
}

/** The pencil lines of one hatched mark: slanted, unevenly spaced, a few cut short. */
export function hatchLines(options: HatchOptions): Array<{ d: string; weight: number; pressure: number }> {
  const random = seededRandom(options.seed);
  const width = HEIGHT * options.aspect;
  const slant = 6 + random() * 2;
  const lines: Array<{ d: string; weight: number; pressure: number }> = [];
  for (let x = PAD_X + slant; x < width - PAD_X; x += 3.4 + random() * 1.6) {
    const short = random() < 0.2 ? random() * 6 : 0;
    const top = PAD_Y + random() * 2;
    const bottom = HEIGHT - PAD_Y - random() * 2 - short;
    const x1 = x + (random() - 0.5);
    const x2 = x - slant + (random() - 0.5) * 1.6;
    // Bowed by a hair, the way a quick wrist stroke is.
    const cx = (x1 + x2) / 2 + (random() - 0.5) * 2.2;
    const cy = (top + bottom) / 2;
    lines.push({
      d: `M${round(x1)} ${round(top)}Q${round(cx)} ${round(cy)} ${round(x2)} ${round(bottom)}`,
      weight: round(1.5 + random() * 0.9),
      pressure: round(0.7 + random() * 0.3)
    });
  }
  return lines;
}

/** Pencil hatching as a CSS mask image, for a run that is only on the timetable. */
export function pencilHatch(options: HatchOptions): string {
  const width = round(HEIGHT * options.aspect);
  const lines = hatchLines(options)
    .map(line => `<path d='${line.d}' stroke-width='${line.weight}' opacity='${line.pressure}'/>`)
    .join('');
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${HEIGHT}' preserveAspectRatio='none'>`
    + `<g fill='none' stroke='#000' stroke-linecap='round'>${lines}</g></svg>`
  );
}

export type MarkKind = 'paint' | 'pencil';

const marks = new Map<string, string>();
/** A screen holds a few dozen marks at most; this only stops a long session from growing it. */
const MAX_MARKS = 240;

/**
 * The mark for one listed arrival, remembered so a template can ask on every render.
 * `id` is whatever names the vehicle (a run number, a bus's vehicle id).
 */
export function arrivalMark(id: string, kind: MarkKind, minutes: number | null, aspect: number): string {
  const load = kind === 'pencil' ? 0 : strokeLoad(minutes);
  const key = `${id}|${kind}|${load}|${aspect}`;
  let mark = marks.get(key);
  if (!mark) {
    if (marks.size >= MAX_MARKS) {
      marks.clear();
    }
    const seed = seedFrom(id);
    mark = kind === 'pencil' ? pencilHatch({ seed, aspect }) : brushStroke({ seed, load, aspect });
    marks.set(key, mark);
  }
  return mark;
}
