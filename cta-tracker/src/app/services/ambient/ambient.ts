// The app's ambient ground: a colour for each month that the page drifts towards a little every
// day, and the light of the sun moving across it through the day. Angular-free so it is
// unit-testable.
//
// Both are kept faint on purpose. The ground stays inside the same luminance bounds as the
// arrivals wall (art-paint.ts), so every ink that passes there passes here, and the light is a
// soft wash a few percent strong. Nobody should notice it change; they should only notice, some
// weeks later, that the app looks different.

import { Rgb, cssRgb, relativeLuminance } from '../art/art-paint';
import { wallThroughPlaster } from '../art/gallery-ground';
import { seedFrom } from '../texture/seeded-random';
import { Ink, plasterTexture } from '../texture/surface-texture';

export type AmbientTheme = 'dark' | 'light';

export interface MonthColour {
  /** What the colour is called, in the rider's words. */
  name: string;
  /** Why it is this month's, in a few words. */
  why: string;
  /** OKLCH hue, in degrees. */
  hue: number;
  /** How much of the theme's chroma the month takes: grey months take less. */
  chroma: number;
}

/** One colour per month, January first. Each is truest on the 15th (see `monthWeights`). */
export const MONTH_COLOURS: readonly MonthColour[] = [
  { name: 'Shelf ice', why: 'the lake freezing white-blue along the shore', hue: 232, chroma: 1 },
  { name: 'Early dusk', why: 'the sky going violet before 5:30', hue: 285, chroma: 0.95 },
  { name: 'River green', why: 'the river dyed for St. Patrick\'s Day', hue: 168, chroma: 1.15 },
  { name: 'First leaves', why: 'yellow-green on the parkway trees', hue: 118, chroma: 1 },
  { name: 'Lilac', why: 'lilacs and tulips in the boulevard beds', hue: 325, chroma: 0.95 },
  { name: 'Lake turquoise', why: 'the lake at the beaches, finally warm enough to swim', hue: 205, chroma: 1.15 },
  { name: 'Sunset coral', why: 'long evenings and fireworks over Navy Pier', hue: 28, chroma: 1.1 },
  { name: 'Prairie gold', why: 'goldenrod, sweet corn, late-summer haze', hue: 88, chroma: 1.05 },
  { name: 'Ivy', why: 'the outfield wall at Wrigley before it turns', hue: 148, chroma: 0.85 },
  { name: 'Rust', why: 'maples, and that ivy turned red', hue: 48, chroma: 1 },
  { name: 'Oak brown', why: 'bare branches and grey gales off the lake', hue: 80, chroma: 0.5 },
  { name: 'Fir', why: 'evergreens at the Christkindlmarket and on the Holiday Train', hue: 160, chroma: 0.75 }
];

/** OKLCH lightness and chroma of the ground on each theme, before the month's own chroma share. */
const GROUND = {
  dark: { l: 0.172, c: 0.02 },
  light: { l: 0.962, c: 0.016 }
} as const;

/** How far night deepens the ground, in OKLCH lightness. */
const NIGHT_SHIFT: Record<AmbientTheme, number> = { dark: -0.018, light: -0.012 };

const MS_PER_DAY = 86_400_000;
const CHICAGO = 'America/Chicago';
/** The Loop, for the sun. */
const CHICAGO_LAT = 41.8781;
const CHICAGO_LON = -87.6298;

// ---- Calendar ----

export interface ChicagoDay {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

/** The Chicago calendar date of an instant, wherever the device is. */
export function chicagoDay(ms: number): ChicagoDay {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CHICAGO, year: 'numeric', month: 'numeric', day: 'numeric'
  }).formatToParts(new Date(ms));
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
  return { year: part('year'), month: part('month'), day: part('day') };
}

/** Whole days since 1970-01-01 for a calendar date, ignoring time zones. */
const dayIndex = (year: number, month: number, day: number) => Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);

export interface MonthWeights {
  /** Index into MONTH_COLOURS of the colour the page is leaving. */
  from: number;
  /** Index of the colour it is heading to. */
  to: number;
  /** 0 on `from`'s 15th, 1 on `to`'s 15th; it moves one step a day, never within a day. */
  t: number;
}

/**
 * Where a day sits between two months' colours. Each month is truest on its 15th, and the page
 * moves from one 15th to the next by an equal step each day, so it is never still and never jumps:
 * a day's change is about a thirtieth of the way from one month to the next.
 */
export function monthWeights({ year, month, day }: ChicagoDay): MonthWeights {
  const today = dayIndex(year, month, day);
  // The 15th on or before today, and the one after it.
  let fromYear = year;
  let fromMonth = day >= 15 ? month : month - 1;
  if (fromMonth < 1) { fromMonth = 12; fromYear -= 1; }
  let toYear = fromYear;
  let toMonth = fromMonth + 1;
  if (toMonth > 12) { toMonth = 1; toYear += 1; }
  const start = dayIndex(fromYear, fromMonth, 15);
  const end = dayIndex(toYear, toMonth, 15);
  return { from: fromMonth - 1, to: toMonth - 1, t: (today - start) / (end - start) };
}

// ---- Colour ----

export interface Oklab { l: number; a: number; b: number }

export function oklch(l: number, c: number, hueDeg: number): Oklab {
  const h = (hueDeg * Math.PI) / 180;
  return { l, a: c * Math.cos(h), b: c * Math.sin(h) };
}

const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/** OKLab to 8-bit sRGB, clipped. */
export function oklabToRgb({ l, a, b }: Oklab): Rgb {
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3, M = m_ ** 3, S = s_ ** 3;
  const lin = [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S
  ];
  const [r, g, bl] = lin.map(v => Math.round(Math.min(1, Math.max(0, toGamma(v))) * 255));
  return { r, g, b: bl };
}

const toLinear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

/** 8-bit sRGB to OKLCH: lightness, chroma and hue in degrees. */
export function rgbToOklch({ r, g, b }: Rgb): { l: number; c: number; h: number } {
  const [R, G, B] = [r, g, b].map(toLinear);
  const l_ = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m_ = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s_ = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  return { l: L, c: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}

export const hex = ({ r, g, b }: Rgb) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

/** A month's colour on a theme, as the page wears it on that month's 15th. */
export function monthGround(index: number, theme: AmbientTheme, lightShift = 0): Oklab {
  const month = MONTH_COLOURS[index];
  const { l, c } = GROUND[theme];
  return oklch(l + lightShift, c * month.chroma, month.hue);
}

/**
 * The ground between two months: the hue turns the short way round from one to the next while the
 * chroma moves between theirs. Mixing in OKLab instead would cut straight across, through grey,
 * and months with nearly opposite hues (June's turquoise and July's coral) would spend a fortnight
 * looking like no colour at all.
 */
export function monthBlend(from: number, to: number, t: number, theme: AmbientTheme, lightShift = 0): Oklab {
  const a = MONTH_COLOURS[from];
  const b = MONTH_COLOURS[to];
  const { l, c } = GROUND[theme];
  const turn = ((b.hue - a.hue + 540) % 360) - 180;
  return oklch(l + lightShift, c * (a.chroma + (b.chroma - a.chroma) * t), a.hue + turn * t);
}

// ---- Sun ----

export interface SunPosition {
  /** Degrees above the horizon (negative after sunset). */
  elevation: number;
  /** Degrees clockwise from north: 90 is east, over the lake. */
  azimuth: number;
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Where the sun is over the Loop at an instant. Accurate to a fraction of a degree, which is plenty. */
export function sunPosition(ms: number, lat = CHICAGO_LAT, lon = CHICAGO_LON): SunPosition {
  const d = ms / MS_PER_DAY - 10957.5; // days since J2000
  const g = rad(357.529 + 0.98560028 * d);
  const q = 280.459 + 0.98564736 * d;
  const lambda = rad(q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const e = rad(23.439 - 0.00000036 * d);
  const ra = Math.atan2(Math.cos(e) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(e) * Math.sin(lambda));
  const gmst = 18.697374558 + 24.06570982441908 * d; // hours
  const hourAngle = rad(gmst * 15 + lon) - ra;
  const phi = rad(lat);
  const elevation = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hourAngle));
  const azimuth = Math.atan2(
    -Math.cos(dec) * Math.sin(hourAngle),
    Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.cos(hourAngle) * Math.sin(phi)
  );
  return { elevation: deg(elevation), azimuth: (deg(azimuth) + 360) % 360 };
}

const smoothstep = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export interface Daylight {
  /** 0 by day, 1 in full night. Deepens the ground a touch. */
  night: number;
  /** How strong the sun's wash is, 0 to 1. */
  strength: number;
  /** Where the wash comes from across the screen, in percent: east (morning, the lake) on the right. */
  x: number;
  /** How far the wash reaches down the screen, in percent: further when the sun is high. */
  reach: number;
  /** OKLCH hue and chroma of the wash; its lightness is the theme's (`washColour`). */
  hue: number;
  chroma: number;
}

/** Lightness of the wash: a glow on the dark theme, a warm sheen just under white on the light one. */
const WASH_L: Record<AmbientTheme, number> = { dark: 0.88, light: 0.985 };

/** The wash's colour on a theme, before its alpha. */
export function washColour(light: Daylight, theme: AmbientTheme): Oklab {
  return oklch(WASH_L[theme], theme === 'light' ? light.chroma * 0.7 : light.chroma, light.hue);
}

/**
 * The sun's light on the page. In the morning a warm wash comes in from the right, the lake side;
 * at noon it is pale and from the top; in the evening it comes from the left, rosier; at night
 * there is none and the ground sits a shade deeper.
 */
export function daylight(sun: SunPosition): Daylight {
  const { elevation, azimuth } = sun;
  const strength = smoothstep(-7, 3, elevation);
  // Low sun is warm and goes rose around sunset; high sun is nearly white.
  const low = 1 - smoothstep(2, 35, elevation);
  const twilight = 1 - smoothstep(-6, 2, elevation);
  const hue = 75 - 45 * twilight;
  const chroma = 0.015 + 0.09 * low;
  return {
    night: 1 - smoothstep(-14, -4, elevation),
    strength,
    x: Math.round(50 + 48 * Math.sin(rad(azimuth))),
    reach: Math.round(45 + 40 * smoothstep(0, 60, elevation)),
    hue,
    chroma
  };
}

/** Peak alpha of the sun's wash on each theme. */
export const LIGHT_ALPHA: Record<AmbientTheme, number> = { dark: 0.075, light: 0.5 };

// ---- The ground ----

export interface AmbientOptions {
  /** Drift through the month colours. Off: the theme's own neutral background. */
  months: boolean;
  /** The sun's light and the night's shade. */
  daylight: boolean;
}

export interface AmbientMoment {
  ms: number;
  theme: AmbientTheme;
  options: AmbientOptions;
  day: ChicagoDay;
  weights: MonthWeights;
  sun: SunPosition;
  /** The sun's light, or null when Daylight is off. */
  light: Daylight | null;
  /** How far the night deepens the ground (OKLCH lightness, 0 or below); already in `ground`. */
  nightShift: number;
  /** The ground the plain month colours paint: the month blend (or neutral), the night's shade in it. */
  ground: Oklab;
  /** Which way a style's marks go: light marks on the dark theme, dark ones on the light. */
  ink: Ink;
}

/** One CSS background layer a style adds. `repeat` defaults to `repeat`. */
export interface AmbientLayer {
  image: string;
  repeat?: string;
  /** Defaults to the top left. */
  position?: string;
  /** Left out, the image's own size; a baked tile says how big it was drawn. */
  size?: string;
  /** Weather in the air, which moves in when it changes (see ThemeService). */
  air?: boolean;
}

/**
 * A way of drawing the ground beyond its colour. Every hook is optional; a style with none is the
 * plain month colours and daylight. The app wears Month Motifs (`month-motifs.ts`).
 */
export interface AmbientStyle {
  /** Replaces the ground colour. It must stay inside the luminance bounds; ambient.spec.ts checks every style. */
  ground?(moment: AmbientMoment): Oklab;
  /** Replaces the sun's wash (a CSS image, or null for none). Left out: the usual wash. */
  wash?(moment: AmbientMoment): string | null;
  /** Layers drawn between the wash and the plaster, top first. Keep their marks faint. */
  layers?(moment: AmbientMoment): AmbientLayer[];
  /** Replaces the plaster (a CSS image that tiles, or null for none). Left out: the usual plaster. */
  plaster?(moment: AmbientMoment): string | null;
}

/** The plain month colours and daylight: no hooks. */
export const PLAIN_STYLE: AmbientStyle = {};

/**
 * How much of the theme's ground chroma a train line's ground takes, against a line of this chroma.
 * Lines are bolder than months, so a station reads as its line at a glance; Brown, the greyest line,
 * comes out quietest and stays apart from Orange, which shares its hue.
 */
const LINE_REFERENCE_CHROMA = 0.12;
const LINE_SHARE = { min: 0.7, max: 2 } as const;

/**
 * A style's ground painted in a train line's colour instead of the month's: the line's hue, at the
 * theme's ground lightness (with the night's shade) and a chroma share that follows how bold the
 * line is. Everything else, the wash, the month's pattern and the plaster, is the base style's.
 */
export function lineGroundStyle(line: Rgb, base: AmbientStyle = PLAIN_STYLE): AmbientStyle {
  const { c, h } = rgbToOklch(line);
  const share = Math.min(LINE_SHARE.max, Math.max(LINE_SHARE.min, c / LINE_REFERENCE_CHROMA));
  return {
    ...base,
    ground: ({ theme, nightShift }) => oklch(GROUND[theme].l + nightShift, GROUND[theme].c * share, h)
  };
}

export interface AmbientGround {
  /** The flat ground colour, also used for the browser's bars. */
  colour: string;
  /** The sun's wash as a CSS image, or null. */
  light: string | null;
  /** What the page is between, for Settings. */
  weights: MonthWeights;
  sun: SunPosition;
}

const NEUTRAL: Record<AmbientTheme, Oklab> = {
  dark: { l: GROUND.dark.l, a: 0, b: 0 },
  light: { l: GROUND.light.l, a: 0, b: 0 }
};

/** Everything a style may draw from, for an instant. Pure. */
export function ambientMoment(ms: number, theme: AmbientTheme, options: AmbientOptions): AmbientMoment {
  const day = chicagoDay(ms);
  const weights = monthWeights(day);
  const sun = sunPosition(ms);
  const light = options.daylight ? daylight(sun) : null;
  const nightShift = light ? NIGHT_SHIFT[theme] * light.night : 0;
  const ground = options.months
    ? monthBlend(weights.from, weights.to, weights.t, theme, nightShift)
    : { ...NEUTRAL[theme], l: NEUTRAL[theme].l + nightShift };
  return { ms, theme, options, day, weights, sun, light, nightShift, ground, ink: theme === 'dark' ? 'light' : 'dark' };
}

/** The usual sun's wash for a moment: a soft radial light from where the sun is, or null. */
export function sunWash({ light, theme }: AmbientMoment): string | null {
  if (!light || light.strength <= 0.01) {
    return null;
  }
  const { r, g, b } = oklabToRgb(washColour(light, theme));
  const alpha = (LIGHT_ALPHA[theme] * light.strength).toFixed(3);
  return `radial-gradient(ellipse 130% ${light.reach}% at ${light.x}% 0%, `
    + `rgba(${r}, ${g}, ${b}, ${alpha}), rgba(${r}, ${g}, ${b}, 0) 100%)`;
}

/** The page's ground at an instant. Pure: the same instant, theme and style always give the same ground. */
export function ambientGround(ms: number, theme: AmbientTheme, options: AmbientOptions, style: AmbientStyle = PLAIN_STYLE): AmbientGround {
  const moment = ambientMoment(ms, theme, options);
  const ground = style.ground ? style.ground(moment) : moment.ground;
  const light = style.wash ? style.wash(moment) : sunWash(moment);
  return { colour: hex(oklabToRgb(ground)), light, weights: moment.weights, sun: moment.sun };
}

/** Luminance of a ground colour under the wash at full strength (alpha over the flat colour). */
export function washedLuminance(ground: Rgb, wash: Rgb, alpha: number): number {
  const over = (a: number, b: number) => Math.round(a * (1 - alpha) + b * alpha);
  return relativeLuminance({ r: over(ground.r, wash.r), g: over(ground.g, wash.g), b: over(ground.b, wash.b) });
}

/**
 * The plaster is the arrivals wall's at half its coat: behind lists and settings it is there to
 * keep the ground from being one flat fill, not to be looked at.
 */
export const PLASTER_STRENGTH = 0.5;

/** What <html> wears: the same things the arrivals wall hands ThemeService. */
export interface AmbientPage {
  /** The ground as seen through its plaster, flat: what iOS paints its bars and strips with. */
  colour: string;
  /** The ground itself, for the surfaces that are tinted to match it. */
  ground: string;
  /** Top first: the sun's wash, the style's layers, the plaster, then the ground's own paint. */
  layers: AmbientLayer[];
}

/** Layers as the four lists CSS takes them in, one entry per layer in each. */
export function layerCss(layers: readonly AmbientLayer[]) {
  const list = (of: (layer: AmbientLayer) => string) => layers.map(of).join(', ') || 'none';
  return {
    texture: list(l => l.image),
    repeat: list(l => l.repeat ?? 'repeat'),
    position: list(l => l.position ?? '0 0'),
    size: list(l => l.size ?? 'auto')
  };
}

/**
 * The page for an instant. The usual plaster is the arrivals wall's, seeded by the month, so its marks
 * change once a month along with everything else and the rest of the app reads as the same building.
 */
export function ambientPage(ms: number, theme: AmbientTheme, options: AmbientOptions, style: AmbientStyle = PLAIN_STYLE): AmbientPage {
  const moment = ambientMoment(ms, theme, options);
  const { colour, light } = ambientGround(ms, theme, options, style);
  const { year, month } = moment.day;
  const plaster = style.plaster
    ? style.plaster(moment)
    : plasterTexture(seedFrom(`ambient-${year}-${month}`), moment.ink, PLASTER_STRENGTH);

  const layers: AmbientLayer[] = [];
  if (light) {
    layers.push({ image: light, repeat: 'no-repeat' });
  }
  layers.push(...(style.layers?.(moment) ?? []));
  if (plaster) {
    layers.push({ image: plaster });
  }
  layers.push({ image: `linear-gradient(${colour}, ${colour})` });

  const rgb = hexToRgb(colour);
  return {
    colour: cssRgb(wallThroughPlaster(rgb, theme, PLASTER_STRENGTH)),
    ground: colour,
    layers
  };
}

export function hexToRgb(value: string): Rgb {
  const n = parseInt(value.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

// ---- Words, for Settings ----

/** Where the page is in the year: "Oak brown, turning to Fir (73% there)". */
export function monthWords({ from, to, t }: MonthWeights): string {
  const percent = Math.round(t * 100);
  if (percent === 0) {
    return `${MONTH_COLOURS[from].name}, at its truest today`;
  }
  return `${MONTH_COLOURS[from].name}, turning to ${MONTH_COLOURS[to].name} (${percent}% there)`;
}

/** What the light is doing now, in a few words. */
export function daylightWords({ elevation, azimuth }: SunPosition): string {
  const morning = azimuth < 180;
  if (elevation < -6) {
    return 'Night: no sun, the page sits a shade darker';
  }
  if (elevation < 4) {
    return morning ? 'Sunrise: warm light from the right, the lake side' : 'Sunset: rosy light from the left';
  }
  if (azimuth < 165) {
    return 'Morning sun from the east, over the lake';
  }
  if (azimuth > 195) {
    return 'Afternoon sun from the west';
  }
  return 'Midday sun, pale and from overhead';
}

/** Each month's colour on a theme, made stronger so the year can be shown as a strip of swatches. */
export function monthSwatches(theme: AmbientTheme, boost = 4): { name: string; colour: string }[] {
  return MONTH_COLOURS.map((month, i) => {
    const { l, c } = GROUND[theme];
    const shown = oklch(theme === 'dark' ? l + 0.14 : l - 0.06, c * month.chroma * boost, month.hue);
    return { name: month.name, colour: hex(oklabToRgb(shown)) };
  });
}

/** Where the page sits along the year, 0 to 1 from January's 15th, for a marker on the swatch strip. */
export function yearPosition({ from, t }: MonthWeights): number {
  return ((from + t) / 12) % 1;
}
