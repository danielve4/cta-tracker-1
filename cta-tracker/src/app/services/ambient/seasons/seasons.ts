// Demo backgrounds built on the seasons: a colour that walks through Chicago's year (lake blue at
// the coldest, leaf green, sand at the warmest, rust, then a dusk plum back to blue), with one more
// thing that changes over the year besides colour. Four of them, for Dani to compare; once one is
// picked the rest are deleted, so each is self-contained below. Angular-free so it is unit-testable.
//
// The rule for all four: barely a change from one day to the next, plainly different one or two
// months apart. Every ground stays inside the arrivals wall's luminance bounds, so the app's inks
// keep their contrast (seasons.spec.ts walks the whole year).

import { Rgb, cssRgb } from '../../art/art-paint';
import { wallThroughPlaster } from '../../art/gallery-ground';
import { seedFrom, seededRandom, svgImage } from '../../texture/seeded-random';
import { plasterTexture } from '../../texture/surface-texture';
import {
  AmbientPage, AmbientTheme, Oklab, PLASTER_STRENGTH, SunPosition, chicagoDay, hex, oklabToRgb, oklch, sunPosition
} from '../ambient';

const MS_PER_DAY = 86_400_000;
const CHICAGO_LAT = 41.8781;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (lo: number, hi: number, x: number) => smooth(clamp((x - lo) / (hi - lo), 0, 1));
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---- The year ----

/** Day of the year in Chicago, 1 to 365 (366 in a leap year). */
export function dayOfYear(ms: number): number {
  const { year, month, day } = chicagoDay(ms);
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / MS_PER_DAY) + 1;
}

export type Season = 'winter' | 'spring' | 'summer' | 'fall';

/**
 * Each season at its truest, on Chicago's temperature curve rather than the calendar: the coldest
 * day is about January 20 and the warmest about July 20. The page eases from one to the next, so it
 * lingers near each peak and moves fastest between them (under 3 degrees of hue a day).
 */
export const SEASON_PEAKS: readonly { season: Season; day: number; hue: number }[] = [
  { season: 'winter', day: 20, hue: 240 },  // lake ice, blue
  { season: 'spring', day: 110, hue: 150 }, // new leaves
  { season: 'summer', day: 201, hue: 95 },  // beach sand
  { season: 'fall', day: 293, hue: 28 }     // rust; on to winter through a dusk plum
];

export interface SeasonPosition {
  from: Season;
  to: Season;
  /** 0 at `from`'s peak, 1 at `to`'s, eased. */
  t: number;
  /** OKLCH hue of the day. */
  hue: number;
}

export function seasonPosition(doy: number): SeasonPosition {
  for (let i = 0; i < SEASON_PEAKS.length; i++) {
    const a = SEASON_PEAKS[i];
    const b = SEASON_PEAKS[(i + 1) % SEASON_PEAKS.length];
    const span = (b.day - a.day + 365) % 365;
    const into = (doy - a.day + 365) % 365;
    if (into < span) {
      const t = smooth(into / span);
      const turn = ((b.hue - a.hue + 540) % 360) - 180;
      return { from: a.season, to: b.season, t, hue: (a.hue + turn * t + 360) % 360 };
    }
  }
  return { from: 'winter', to: 'spring', t: 0, hue: SEASON_PEAKS[0].hue };
}

/**
 * The season's ground, about 1.7 times as saturated as the first sketch so two months apart reads as
 * two colours. Lightness is fixed per theme; `lift` moves it a little for a second field.
 */
const GROUND: Record<AmbientTheme, { l: number; c: number }> = {
  dark: { l: 0.195, c: 0.037 },
  light: { l: 0.958, c: 0.03 }
};

export function seasonGround(hue: number, theme: AmbientTheme, lift = 0, chromaScale = 1): Oklab {
  const { l, c } = GROUND[theme];
  return oklch(l + lift, c * chromaScale, hue);
}

/** Hours of daylight in Chicago on a day of the year: about 9.1 at the winter solstice, 15.2 at the summer one. */
export function daylightHours(doy: number, lat = CHICAGO_LAT): number {
  const declination = rad(23.44) * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  const x = clamp(-Math.tan(rad(lat)) * Math.tan(declination), -1, 1);
  return (24 / Math.PI) * Math.acos(x);
}

/** How high the sun gets at noon over Chicago: about 25 degrees in December, 72 in June. */
export function noonElevation(doy: number, lat = CHICAGO_LAT): number {
  const declination = 23.44 * Math.sin((2 * Math.PI * (284 + doy)) / 365);
  return 90 - lat + declination;
}

// ---- Shared bits ----

const plasterFor = (ms: number, theme: AmbientTheme) => {
  const { year, month } = chicagoDay(ms);
  return plasterTexture(seedFrom(`ambient-${year}-${month}`), theme === 'dark' ? 'light' : 'dark', PLASTER_STRENGTH);
};

const flat = (colour: string) => `linear-gradient(${colour}, ${colour})`;

const rgba = ({ r, g, b }: Rgb, alpha: number) => `rgba(${r}, ${g}, ${b}, ${+alpha.toFixed(3)})`;

/** A page from its layers, top first. The flat colour is the bottom field seen through the plaster. */
function page(groundHex: string, layers: { image: string; repeat: string }[], theme: AmbientTheme): AmbientPage {
  const n = parseInt(groundHex.slice(1), 16);
  const rgb = { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  return {
    colour: cssRgb(wallThroughPlaster(rgb, theme, PLASTER_STRENGTH)),
    ground: groundHex,
    texture: layers.map(l => l.image).join(', '),
    repeat: layers.map(l => l.repeat).join(', ')
  };
}

// ---- 1. Lake horizon ----

/** Where the sky meets the lake, as a share of the screen's height: 30% at the shortest day, 72% at the longest. */
export function horizonAt(doy: number): number {
  const hours = daylightHours(doy);
  return lerp(0.3, 0.72, clamp((hours - 9.1) / (15.2 - 9.1), 0, 1));
}

/** The sky is a shade lighter than the ground and the lake a shade darker and a little bluer. */
const SKY_LIFT: Record<AmbientTheme, number> = { dark: 0.022, light: 0.016 };
const LAKE_LIFT: Record<AmbientTheme, number> = { dark: -0.022, light: -0.014 };

export function lakeFields(doy: number, theme: AmbientTheme): { sky: Oklab; lake: Oklab; horizon: number } {
  const { hue } = seasonPosition(doy);
  return {
    sky: seasonGround(hue, theme, SKY_LIFT[theme]),
    lake: seasonGround((hue + 20) % 360, theme, LAKE_LIFT[theme], 0.85),
    horizon: horizonAt(doy)
  };
}

/**
 * Two soft fields of colour, sky over lake, like a colour-field painting. The sky grows with the
 * day's light: a thin strip in December, most of the screen in June. The edge is soft (12% of the
 * screen) so it reads as a change of light, not a line. Below the first screen it is all lake.
 */
export function lakeHorizonPage(ms: number, theme: AmbientTheme): AmbientPage {
  const { sky, lake, horizon } = lakeFields(dayOfYear(ms), theme);
  const skyHex = hex(oklabToRgb(sky));
  const lakeHex = hex(oklabToRgb(lake));
  const top = Math.round((horizon - 0.06) * 1000) / 10;
  const bottom = Math.round((horizon + 0.06) * 1000) / 10;
  const fields = `linear-gradient(to bottom, ${skyHex} 0%, ${skyHex} ${top}%, ${lakeHex} ${bottom}%, ${lakeHex} 100%)`;
  return page(lakeHex, [
    { image: plasterFor(ms, theme), repeat: 'repeat' },
    { image: fields, repeat: 'no-repeat' },
    { image: flat(lakeHex), repeat: 'repeat' }
  ], theme);
}

// ---- 2. Window light ----

export interface WindowLight {
  /** 0 at night, 1 in daylight. */
  strength: number;
  /** CSS gradient angle in degrees. The shafts slant at the noon sun's height, steeper in summer. */
  angle: number;
  /** Where the panes sit along the gradient, percent: they cross the screen as the sun crosses the sky. */
  at: number;
  /** Width of each pane, percent: wider when the sun is low and its light spreads further. */
  width: number;
}

/**
 * Light through a two-pane window, falling on the wall. Its slant is the season (the sun's noon
 * height), its place is the hour (the sun's azimuth): it comes in from the left in the morning, the
 * sun being east over the lake, and has moved to the right by evening. At night there is none.
 */
export function windowLight(doy: number, sun: SunPosition): WindowLight {
  const slant = clamp(noonElevation(doy), 20, 75);
  const across = clamp((sun.azimuth - 90) / 180, 0, 1); // 0 at due east, 1 at due west
  return {
    strength: smoothstep(-4, 6, sun.elevation),
    // The shafts rise to the right at the sun's noon height in the morning (the sun is east, on the
    // right), stand upright around noon and lean the other way by evening. The gradient runs across them.
    angle: Math.round(180 - (slant + (180 - 2 * slant) * across)),
    at: Math.round(lerp(18, 82, across)),
    width: Math.round(lerp(9, 5, (slant - 20) / 55))
  };
}

const LIGHT: Record<AmbientTheme, { l: number; alpha: number }> = {
  dark: { l: 0.86, alpha: 0.06 },
  light: { l: 0.995, alpha: 0.55 }
};

export function windowLightPage(ms: number, theme: AmbientTheme): AmbientPage {
  const doy = dayOfYear(ms);
  const { hue } = seasonPosition(doy);
  const groundHex = hex(oklabToRgb(seasonGround(hue, theme)));
  const sun = sunPosition(ms);
  const pane = windowLight(doy, sun);
  const layers = [
    { image: plasterFor(ms, theme), repeat: 'repeat' },
    { image: flat(groundHex), repeat: 'repeat' }
  ];
  if (pane.strength > 0.01) {
    // Warm when the sun is low, nearly white when it is high.
    const warmth = 1 - smoothstep(5, 40, sun.elevation);
    const ink = oklabToRgb(oklch(LIGHT[theme].l, 0.02 + 0.05 * warmth, 70));
    const a = LIGHT[theme].alpha * pane.strength;
    const on = rgba(ink, a);
    const off = rgba(ink, 0);
    const w = pane.width;
    const gap = 1.2; // the mullion's shadow between the panes
    const p0 = pane.at - w - gap / 2;
    const stops = [
      `${off} ${p0 - 2}%`, `${on} ${p0}%`, `${on} ${p0 + w}%`, `${off} ${p0 + w + 0.3}%`,
      `${off} ${p0 + w + gap - 0.3}%`, `${on} ${p0 + w + gap}%`, `${on} ${p0 + 2 * w + gap}%`, `${off} ${p0 + 2 * w + gap + 2}%`
    ].map(s => s.replace(/(-?\d+\.\d{2})\d+%/, '$1%'));
    layers.unshift({ image: `linear-gradient(${pane.angle}deg, ${stops.join(', ')})`, repeat: 'no-repeat' });
  }
  return page(groundHex, layers, theme);
}

// ---- 3. Morphing marks ----

/** The mark each season draws: ice crystals, seeds, small flowers, leaves. */
const MARK_FOR: Record<Season, 'crystal' | 'seed' | 'flower' | 'leaf'> = {
  winter: 'crystal', spring: 'seed', summer: 'flower', fall: 'leaf'
};

function markShape(kind: 'crystal' | 'seed' | 'flower' | 'leaf', size: number): string {
  const r = size / 2;
  switch (kind) {
    case 'crystal': {
      const arms = [0, 60, 120].map(a => {
        const x = +(r * Math.cos(rad(a))).toFixed(2);
        const y = +(r * Math.sin(rad(a))).toFixed(2);
        return `M${-x} ${-y}L${x} ${y}`;
      }).join('');
      const ticks = [0, 60, 120, 180, 240, 300].map(a => {
        const cx = r * 0.55 * Math.cos(rad(a));
        const cy = r * 0.55 * Math.sin(rad(a));
        const t = r * 0.22;
        const p = (b: number) => `${(cx + t * Math.cos(rad(a + b))).toFixed(2)} ${(cy + t * Math.sin(rad(a + b))).toFixed(2)}`;
        return `M${p(150)}L${cx.toFixed(2)} ${cy.toFixed(2)}L${p(-150)}`;
      }).join('');
      return `<path d='${arms}${ticks}' fill='none' stroke-width='1' stroke-linecap='round'/>`;
    }
    case 'seed':
      return `<path d='M0 ${-r}C${r * 0.55} ${-r * 0.3} ${r * 0.45} ${r * 0.7} 0 ${r}C${-r * 0.45} ${r * 0.7} ${-r * 0.55} ${-r * 0.3} 0 ${-r}Z' stroke='none'/>`;
    case 'flower':
      return [0, 72, 144, 216, 288].map(a =>
        `<circle cx='${(r * 0.5 * Math.cos(rad(a))).toFixed(2)}' cy='${(r * 0.5 * Math.sin(rad(a))).toFixed(2)}' r='${(r * 0.36).toFixed(2)}' stroke='none'/>`
      ).join('');
    case 'leaf':
      return `<path d='M0 ${-r}Q${r * 0.75} 0 0 ${r}Q${-r * 0.75} 0 0 ${-r}Z' stroke='none'/>`
        + `<path d='M0 ${-r * 0.9}L0 ${r * 1.25}' fill='none' stroke-width='.8'/>`;
  }
}

const MARK_INK: Record<AmbientTheme, { l: number; c: number }> = {
  dark: { l: 0.29, c: 0.05 },
  light: { l: 0.895, c: 0.045 }
};

export interface MarkState {
  from: 'crystal' | 'seed' | 'flower' | 'leaf';
  to: 'crystal' | 'seed' | 'flower' | 'leaf';
  /** How far the marks have turned into `to`, eased. */
  t: number;
  /** Every mark turns half a degree a day. */
  turn: number;
  /** In the fall the leaves slip down the screen, up to 40 px by the turn of winter. */
  fall: number;
}

export function markState(doy: number): MarkState {
  const { from, to, t } = seasonPosition(doy);
  return {
    from: MARK_FOR[from],
    to: MARK_FOR[to],
    // The change between shapes happens in the middle half of the walk; near a peak the marks hold.
    t: smoothstep(0.25, 0.75, t),
    turn: (doy * 0.5) % 360,
    fall: from === 'fall' ? Math.round(40 * t) : 0
  };
}

/**
 * A few small marks scattered at fixed places (the same every day, seeded once), whose shape turns
 * with the season: six-armed ice crystals in winter round into seeds in spring, open into small
 * flowers in summer and become leaves in the fall, which tilt and slip lower as the season runs.
 */
export function marksTexture(doy: number, theme: AmbientTheme, hue: number): string {
  const random = seededRandom(seedFrom('season-marks'));
  const state = markState(doy);
  const ink = hex(oklabToRgb(oklch(MARK_INK[theme].l, MARK_INK[theme].c, hue)));
  const width = 300;
  const height = 420;
  const marks: string[] = [];
  const count = 11;
  for (let i = 0; i < count; i++) {
    const x = (random() * width).toFixed(1);
    const y = (random() * height).toFixed(1);
    const size = 9 + random() * 7;
    const spin = random() * 360;
    const tilt = (spin + state.turn).toFixed(1);
    const draw = (kind: MarkState['from'], opacity: number, drop: number) => opacity < 0.01 ? '' :
      `<g transform='translate(${x} ${(+y + drop).toFixed(1)}) rotate(${tilt})' opacity='${opacity.toFixed(3)}'>${markShape(kind, size)}</g>`;
    const fromDrop = state.from === 'leaf' ? state.fall : 0;
    marks.push(draw(state.from, 1 - state.t, fromDrop), draw(state.to, state.t, 0));
  }
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>`
    + `<g fill='${ink}' stroke='${ink}'>${marks.join('')}</g></svg>`
  );
}

export function morphingMarksPage(ms: number, theme: AmbientTheme): AmbientPage {
  const doy = dayOfYear(ms);
  const { hue } = seasonPosition(doy);
  const groundHex = hex(oklabToRgb(seasonGround(hue, theme)));
  return page(groundHex, [
    { image: marksTexture(doy, theme, hue), repeat: 'repeat' },
    { image: plasterFor(ms, theme), repeat: 'repeat' },
    { image: flat(groundHex), repeat: 'repeat' }
  ], theme);
}

// ---- 4. Grain direction ----

/**
 * The grain's frequency across and down at each season's peak. A high frequency across with a low
 * one down draws vertical streaks; the other way round, horizontal ones. Winter is fine sleet, spring
 * a soft mottle, summer coarse and round like sun-bleached paper, fall long streaks of wind off the lake.
 */
export const GRAIN_AT: Record<Season, { x: number; y: number; alpha: number }> = {
  winter: { x: 0.95, y: 0.07, alpha: 1 },
  spring: { x: 0.22, y: 0.22, alpha: 0.85 },
  summer: { x: 0.11, y: 0.11, alpha: 1.1 },
  fall: { x: 0.045, y: 0.75, alpha: 1 }
};

export function grainAt(doy: number): { x: number; y: number; alpha: number } {
  const { from, to, t } = seasonPosition(doy);
  const a = GRAIN_AT[from];
  const b = GRAIN_AT[to];
  // In log space, so the stretch changes at an even pace.
  const log = (p: number, q: number) => Math.exp(lerp(Math.log(p), Math.log(q), t));
  return { x: log(a.x, b.x), y: log(a.y, b.y), alpha: lerp(a.alpha, b.alpha, t) };
}

export function grainTexture(doy: number, theme: AmbientTheme): string {
  const { x, y, alpha } = grainAt(doy);
  const c = theme === 'dark' ? 1 : 0;
  const scale = (theme === 'dark' ? 0.34 : 0.4) * alpha;
  const offset = (theme === 'dark' ? -0.13 : -0.155) * alpha;
  const size = 320;
  return svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>`
    + `<filter id='g' x='0' y='0' width='100%' height='100%'>`
    + `<feTurbulence type='fractalNoise' baseFrequency='${x.toFixed(4)} ${y.toFixed(4)}' numOctaves='3' seed='${(doy % 7) + 3}' stitchTiles='stitch'/>`
    + `<feColorMatrix values='0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 0 ${c} 0 0 0 ${scale.toFixed(3)} ${offset.toFixed(4)}'/></filter>`
    + `<rect width='${size}' height='${size}' filter='url(#g)'/></svg>`
  );
}

export function grainDirectionPage(ms: number, theme: AmbientTheme): AmbientPage {
  const doy = dayOfYear(ms);
  const { hue } = seasonPosition(doy);
  const groundHex = hex(oklabToRgb(seasonGround(hue, theme)));
  return page(groundHex, [
    { image: grainTexture(doy, theme), repeat: 'repeat' },
    { image: flat(groundHex), repeat: 'repeat' }
  ], theme);
}

// ---- The four, for the demo picker ----

export interface SeasonStyle {
  id: string;
  name: string;
  /** One line for Settings. */
  about: string;
  page(ms: number, theme: AmbientTheme): AmbientPage;
}

export const SEASON_STYLES: readonly SeasonStyle[] = [
  {
    id: 'season-lake', name: 'Seasons: lake horizon',
    about: 'Sky over lake; the sky grows with Chicago\'s daylight, a strip in December, most of the screen in June.',
    page: lakeHorizonPage
  },
  {
    id: 'season-window', name: 'Seasons: window light',
    about: 'Light through a window: long and low in winter, steep in summer, crossing the screen through the day.',
    page: windowLightPage
  },
  {
    id: 'season-marks', name: 'Seasons: morphing marks',
    about: 'Small marks that turn from ice crystals to seeds, flowers, then falling leaves.',
    page: morphingMarksPage
  },
  {
    id: 'season-grain', name: 'Seasons: grain direction',
    about: 'Grain that runs like sleet in winter, soft in spring, coarse in summer, wind streaks in fall.',
    page: grainDirectionPage
  }
];
