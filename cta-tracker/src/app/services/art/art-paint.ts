// The colours an arrivals screen is painted in: the wall, which takes its colour from the stop's
// artwork, and the paint of the brushstrokes, which is the line's colour (or, for a bus, the
// artwork's) moved just far enough to be seen. Angular-free so it is unit-testable.
//
// Contrast is decided here and not by eye. Every ground on the screen is held inside a luminance
// bound, and every paint is pushed past the luminance that gives 3:1 against the worst ground in
// that bound, so Brown and Purple cannot sink into a dark wall and Yellow cannot vanish into
// paper. gallery-contrast.spec.ts pins the bounds against the stylesheet.

import { Artwork } from './art-catalog';

export interface Rgb { r: number; g: number; b: number; }
/** Hue in degrees, saturation and lightness in percent, as the catalog stores them. */
export interface Hsl { h: number; s: number; l: number; }
export type GalleryTheme = 'dark' | 'light';

/** No ground on the dark theme is brighter than this (relative luminance)... */
export const DARK_GROUND_MAX_LUMINANCE = 0.02;
/** ...and none on the light theme is darker than this. */
export const LIGHT_GROUND_MIN_LUMINANCE = 0.75;
/** WCAG's floor for a graphic that carries meaning. */
export const PAINT_CONTRAST = 3;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance({ r, g, b }: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two luminances, 1 to 21. */
export function contrastOf(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  return contrastOf(relativeLuminance(a), relativeLuminance(b));
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const sat = clamp(s, 0, 100) / 100;
  const light = clamp(l, 0, 100) / 100;
  const chroma = (1 - Math.abs(2 * light - 1)) * sat;
  const sector = (((h % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((sector % 2) - 1));
  const [r, g, b] = sector < 1 ? [chroma, x, 0]
    : sector < 2 ? [x, chroma, 0]
    : sector < 3 ? [0, chroma, x]
    : sector < 4 ? [0, x, chroma]
    : sector < 5 ? [x, 0, chroma]
    : [chroma, 0, x];
  const m = light - chroma / 2;
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) {
    return { h: 0, s: 0, l: l * 100 };
  }
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === rn ? ((gn - bn) / d + 6) % 6 : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return { h: h * 60, s: s * 100, l: l * 100 };
}

export function cssRgb({ r, g, b }: Rgb): string {
  return `rgb(${r} ${g} ${b})`;
}

/** The darkest a paint may be on the dark theme, and the lightest on the light one. */
export function paintLuminanceLimit(theme: GalleryTheme): number {
  return theme === 'dark'
    ? PAINT_CONTRAST * (DARK_GROUND_MAX_LUMINANCE + 0.05) - 0.05
    : (LIGHT_GROUND_MIN_LUMINANCE + 0.05) / PAINT_CONTRAST - 0.05;
}

/**
 * A colour as paint for one theme: the same hue and saturation, with lightness moved only as far
 * as contrast needs. A colour that already clears the limit comes back unchanged.
 */
export function paintOn(colour: Hsl, theme: GalleryTheme): Rgb {
  const limit = paintLuminanceLimit(theme);
  const passes = (l: number) => {
    const luminance = relativeLuminance(hslToRgb({ ...colour, l }));
    return theme === 'dark' ? luminance >= limit : luminance <= limit;
  };
  if (passes(colour.l)) {
    return hslToRgb(colour);
  }
  // Luminance rises with lightness, so the nearest passing lightness can be bisected.
  let fail = colour.l;
  let pass = theme === 'dark' ? 100 : 0;
  for (let i = 0; i < 16; i++) {
    const mid = (fail + pass) / 2;
    if (passes(mid)) {
      pass = mid;
    } else {
      fail = mid;
    }
  }
  return hslToRgb({ ...colour, l: pass });
}

/** CTA's line colours, the same values as the `--cta-*` tokens in styles.css. */
export const LINE_COLOURS: Record<string, Rgb> = {
  Red: { r: 198, g: 12, b: 48 },
  Blue: { r: 0, g: 161, b: 222 },
  Brn: { r: 98, g: 54, b: 27 },
  G: { r: 0, g: 155, b: 58 },
  Org: { r: 249, g: 70, b: 28 },
  P: { r: 82, g: 35, b: 152 },
  Pink: { r: 226, g: 126, b: 166 },
  Y: { r: 249, g: 227, b: 0 }
};

/** What a bus screen is painted in when its artwork is too grey to lend a colour. */
export const BUS_SLATE: Rgb = { r: 90, g: 107, b: 126 };

/** A train line's paint, or null for a line code CTA has not got. */
export function linePaint(line: string, theme: GalleryTheme): string | null {
  const colour = LINE_COLOURS[line];
  return colour ? cssRgb(paintOn(rgbToHsl(colour), theme)) : null;
}

/** Below this the museum's colour tag is a grey; most of the Chicago pool is stone and ironwork. */
export const MIN_TINT_SATURATION = 20;

/**
 * A bus screen's paint. Buses have no line colour, so where a train picks art to match its line,
 * a bus takes its colour from the art, and falls back to slate when the work is too grey.
 */
export function busPaint(work: Artwork | null | undefined, theme: GalleryTheme): string {
  if (!work || work.color.s < MIN_TINT_SATURATION) {
    return cssRgb(paintOn(rgbToHsl(BUS_SLATE), theme));
  }
  const { h, s, l } = work.color;
  // Held to a band that still reads as a colour: not a pastel, not a near-black.
  return cssRgb(paintOn({ h, s: clamp(s, 35, 70), l: clamp(l, 32, 50) }, theme));
}

/** Lightness of the wall on each theme, and how much of the work's saturation it keeps. */
const WALL = {
  dark: { l: 11, keep: 0.55, max: 34 },
  light: { l: 92, keep: 0.6, max: 38 }
} as const;

/** The wall with no artwork: the app's own ground, a shade off neutral. */
const BARE_WALL: Record<GalleryTheme, Hsl> = {
  dark: { h: 240, s: 8, l: 6 },
  light: { h: 60, s: 10, l: 93 }
};

/**
 * The wall's colour, taken from the stop's artwork the way a gallery repaints a room for what
 * hangs in it. Only the hue and a share of the saturation carry over; lightness is fixed per
 * theme, which is what keeps every wall inside the luminance bounds above. A grey work gives a
 * near-neutral wall, with no threshold to jump across.
 */
export function wallColour(work: Artwork | null | undefined, theme: GalleryTheme): Rgb {
  if (!work) {
    return hslToRgb(BARE_WALL[theme]);
  }
  const wall = WALL[theme];
  return hslToRgb({ h: work.color.h, s: Math.min(wall.max, work.color.s * wall.keep), l: wall.l });
}

export function wallPaint(work: Artwork | null | undefined, theme: GalleryTheme): string {
  return cssRgb(wallColour(work, theme));
}
