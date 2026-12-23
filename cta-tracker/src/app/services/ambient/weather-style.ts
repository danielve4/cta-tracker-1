// The weather on the page: a way of wearing it over any ambient style. Angular-free.
//
// Three things change in every look. The light: cloud takes the sun's wash away and greys the
// ground. The month's own pattern: it leans with the wind, carries snow, runs in the rain and goes
// soft in fog. And the cold: below about 23°F of feel, frost grows in from the top corners.
// What falls is then drawn, or not, depending on the look.

import { AmbientLayer, AmbientMoment, AmbientStyle, AmbientTheme, LIGHT_ALPHA, daylight, oklabToRgb, washColour } from './ambient';
import { MotifMood, leanStep, motifLayers } from './month-motifs';
import { n } from './marks';
import { seedFrom, seededRandom, svgImage } from '../texture/seeded-random';
import { Weather, frost, windLean } from '../weather/weather';

/**
 * pattern: only the month's own marks take the weather.
 * print: rain, snow, wind and mist are also drawn over the page, the way woodblock printmakers did.
 * sky: they are drawn only behind the top of the page, stronger, and fade out by the first arrival.
 */
export type WeatherLook = 'pattern' | 'print' | 'sky';

type Random = () => number;

/** What a kind of weather is drawn in on each theme, and how strongly. */
interface Paint { colour: string; alpha: number }
const RAIN: Record<AmbientTheme, Paint> = { dark: { colour: '#cfe2f5', alpha: 0.17 }, light: { colour: '#1c2f44', alpha: 0.2 } };
const SNOW: Record<AmbientTheme, Paint> = { dark: { colour: '#fff', alpha: 0.45 }, light: { colour: '#fff', alpha: 1 } };
const WIND: Record<AmbientTheme, Paint> = { dark: { colour: '#fff', alpha: 0.13 }, light: { colour: '#1c2f44', alpha: 0.15 } };
const MIST: Record<AmbientTheme, Paint> = { dark: { colour: '#dfe8ee', alpha: 0.05 }, light: { colour: '#fff', alpha: 0.42 } };
const FROST: Record<AmbientTheme, Paint> = { dark: { colour: '#e6f3ff', alpha: 0.42 }, light: { colour: '#fff', alpha: 0.95 } };

/** How much further the page is taken from its usual ground, in OKLCH lightness, at full weather. */
const GROUND_SHIFT = {
  // Night snow lights a city up; fog glows. Dark pages lift, light pages settle to a sky white flakes show on.
  dark: { cloud: 0, snow: 0.02, rain: -0.008, fog: 0.028, cold: 0 },
  light: { cloud: -0.008, snow: -0.02, rain: -0.016, fog: -0.016, cold: -0.022 }
} as const;
/** The palest and deepest a page may go, so every ink on it keeps its contrast (see art-paint's bounds). */
const GROUND_LIMIT: Record<AmbientTheme, [number, number]> = { dark: [0.14, 0.25], light: [0.938, 0.97] };

/** Tall enough that the eye does not find the repeat on a phone. */
const TILE = { w: 300, h: 460 };
/** How far down the page the sky look reaches. */
const SKY_H = 330;

// ---- Marks ----

/** Rain: straight fine lines, all one slope. Hiroshige cut two blocks of them, one a hair steeper. */
function rainMarks(r: Random, heavy: number, lean: number, h: number): string {
  let out = '';
  const count = Math.round((26 + heavy * 74) * (h / TILE.h));
  for (let k = 0; k < count; k++) {
    const len = 34 + r() * 70 * (0.6 + heavy * 0.6);
    const slope = lean * 0.75 + 0.05 + (k % 2 ? 0.045 : 0);
    const [x, y] = [r() * TILE.w, r() * h];
    out += `<path stroke-width='${n(0.5 + r() * 0.5)}' d='M${n(x)},${n(y)}l${n(len * slope)},${n(len)}'/>`;
  }
  return out;
}

/** Snow: bare paper showing through as round dots, mostly small, drawn out a little only in a gale. */
function snowMarks(r: Random, heavy: number, lean: number, h: number): string {
  let out = '';
  const count = Math.round((60 + heavy * 170) * (h / TILE.h));
  const tilt = n(90 - lean * 62);
  const drawn = Math.max(0, Math.abs(lean) - 0.35);
  for (let k = 0; k < count; k++) {
    const rad = (k % 8 === 0 ? 1.9 : k % 3 === 0 ? 1.25 : 0.75) * (0.85 + r() * 0.3) * (1 - drawn * 0.5);
    const [x, y] = [n(r() * TILE.w), n(r() * h)];
    const shape = drawn
      ? `<ellipse cx='${x}' cy='${y}' rx='${(rad * (1 + drawn * 3.2)).toFixed(2)}' ry='${rad.toFixed(2)}' transform='rotate(${tilt} ${x} ${y})'`
      : `<circle cx='${x}' cy='${y}' r='${rad.toFixed(2)}'`;
    out += `${shape} fill='currentColor' stroke='none' fill-opacity='${(0.55 + r() * 0.45).toFixed(2)}'/>`;
  }
  return out;
}

/** Wind with nothing falling: long strokes that lift and settle. */
function windMarks(r: Random, lean: number, h: number): string {
  let out = '';
  const count = Math.round((4 + Math.abs(lean) * 12) * (h / TILE.h));
  for (let k = 0; k < count; k++) {
    const len = (90 + r() * 130) * Math.sign(lean);
    const rise = 5 + r() * 10;
    const [x, y] = [r() * TILE.w, r() * h];
    const d = `M${n(x)},${n(y)}c${n(len * 0.3)},${n(-rise)} ${n(len * 0.55)},${n(rise * 0.7)} ${n(len)},${n(-rise * 0.35)}`;
    out += `<path stroke-width='${n(0.7 + r() * 0.6)}' d='${d}'/>`;
    if (k % 2) {
      out += `<path stroke-width='0.5' d='M${n(x + len * 0.18)},${n(y + 4)}c${n(len * 0.25)},${n(-rise * 0.8)} ${n(len * 0.4)},${n(rise * 0.6)} ${n(len * 0.62)},${n(-rise * 0.2)}'/>`;
    }
  }
  return out;
}

/** Fog: the flat, round-ended bands of mist printmakers laid across a view. */
function mistMarks(r: Random, fog: number, h: number): string {
  let out = '';
  const count = Math.round((5 + fog * 9) * (h / TILE.h));
  for (let k = 0; k < count; k++) {
    const y = ((k + 0.2 + r() * 0.6) * h) / count;
    const x = r() * TILE.w;
    const tall = 12 + r() * 16;
    for (let band = 0; band < 3; band++) {
      const w = 90 + r() * 150;
      out += `<rect x='${n(x + (r() - 0.5) * 90)}' y='${n(y + band * tall * 0.55)}' width='${n(w)}' height='${n(tall)}' rx='${n(tall / 2)}' fill='currentColor' stroke='none'/>`;
    }
  }
  return out;
}

/** Marks as a tile that meets itself at the edges, or as a strip along the top that fades out downwards. */
function tile(marks: string, h: number, { colour, alpha }: Paint, strip: boolean): AmbientLayer {
  const uses: string[] = [];
  for (const dx of [-TILE.w, 0, TILE.w]) {
    for (const dy of strip ? [0] : [-h, 0, h]) {
      uses.push(`<use href='#m' x='${dx}' y='${dy}'/>`);
    }
  }
  const fade = strip
    ? `<linearGradient id='g' x2='0' y2='1'><stop offset='.35' stop-color='#fff'/><stop offset='1' stop-color='#fff' stop-opacity='0'/></linearGradient>`
      + `<mask id='k'><rect width='${TILE.w}' height='${h}' fill='url(#g)'/></mask>`
    : '';
  return {
    image: svgImage(
      `<svg xmlns='http://www.w3.org/2000/svg' width='${TILE.w}' height='${h}' color='${colour}'><defs>${fade}`
      + `<g id='m' fill='none' stroke='currentColor' stroke-linecap='round'>${marks}</g></defs>`
      + `<g opacity='${alpha.toFixed(3)}'${strip ? ` mask='url(#k)'` : ''}>${uses.join('')}</g></svg>`
    ),
    repeat: strip ? 'repeat-x' : 'repeat'
  };
}

/**
 * One corner's frost: fern fronds growing in from the two edges that meet there, the longest nearest
 * the corner, each curling a little, with leaves that get shorter towards the tip. They start all
 * along the edges and never from one point, or the corner reads as a cobweb. One path per weight.
 */
function frostFerns(r: Random, amount: number, reach: number): string {
  const paths = ['', '', ''];
  const leaf = (x: number, y: number, a: number, len: number) => {
    const [dx, dy] = [Math.cos(a) * len, Math.sin(a) * len];
    paths[1] += `M${n(x)},${n(y)}l${n(dx)},${n(dy)}`;
    for (let t = 0.25, side = 1; t < 0.95 && len > 7; t += Math.max(0.12, 3.4 / len), side = -side) {
      const twig = len * 0.3 * (1 - t) + 1.6;
      paths[0] += `M${n(x + dx * t)},${n(y + dy * t)}l${n(Math.cos(a + side * 0.85) * twig)},${n(Math.sin(a + side * 0.85) * twig)}`;
    }
  };
  const fronds = 4 + Math.round(amount * 6);
  for (let k = 0; k < fronds; k++) {
    const along = ((k >> 1) + r() * 0.7) / (fronds / 2);
    const fromTop = k % 2 === 0;
    const len = reach * (0.62 - along * 0.38) * (0.8 + r() * 0.4);
    const steps = Math.max(3, Math.round(len / 5.5));
    const curl = (r() - 0.5) * 1.5;
    let [x, y] = fromTop ? [along * reach * 0.85, -2] : [-2, along * reach * 0.7];
    let a = (fromTop ? 0.75 + along * 0.7 : 0.7 - along * 0.6) + (r() - 0.5) * 0.5;
    paths[2] += `M${n(x)},${n(y)}`;
    for (let s = 1; s <= steps; s++) {
      a += (curl * s) / (steps * steps) * 2;
      x += (Math.cos(a) * len) / steps;
      y += (Math.sin(a) * len) / steps;
      paths[2] += `L${n(x)},${n(y)}`;
      if (s < steps) {
        leaf(x, y, a + (s % 2 ? 0.95 : -0.95), len * 0.3 * (1 - s / steps) + 2);
      }
    }
  }
  return paths.map((d, i) => `<path stroke-width='${[0.45, 0.6, 0.9][i]}' d='${d}'/>`).join('');
}

function frostLayers(amount: number, theme: AmbientTheme): AmbientLayer[] {
  if (amount <= 0) {
    return [];
  }
  // In fifths, so a degree's change does not redraw it.
  const step = Math.ceil(amount * 5) / 5;
  const reach = 70 + step * 130;
  const size = Math.round(reach + 10);
  const { colour, alpha } = FROST[theme];
  const corner = (seed: string, flip: boolean) => svgImage(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>`
    + `<radialGradient id='g' gradientUnits='userSpaceOnUse' cx='0' cy='0' r='${size}'><stop stop-color='${colour}'/><stop offset='1' stop-color='${colour}' stop-opacity='0'/></radialGradient>`
    + `<g opacity='${(alpha * (0.6 + step * 0.4)).toFixed(3)}' fill='none' stroke='url(#g)' stroke-linecap='round'${flip ? ` transform='matrix(-1 0 0 1 ${size} 0)'` : ''}>`
    + `${frostFerns(seededRandom(seedFrom(seed)), step, reach)}</g></svg>`
  );
  return [
    { image: corner('frost-left', false), repeat: 'no-repeat', position: '0 0' },
    { image: corner('frost-right', true), repeat: 'no-repeat', position: '100% 0' }
  ];
}

// ---- The style ----

/** Everything drawn for what is in the air, in the look's own reach. */
function airLayers(weather: Weather, look: WeatherLook, theme: AmbientTheme): AmbientLayer[] {
  if (look === 'pattern') {
    return [];
  }
  const strip = look === 'sky';
  const h = strip ? SKY_H : TILE.h;
  const lean = leanStep(windLean(weather));
  const { falling, heavy, fog } = weather;
  const at = (name: string) => seededRandom(seedFrom(`weather-${name}`));
  const paint = ({ colour, alpha }: Paint): Paint => ({ colour, alpha: Math.min(1, alpha * (strip ? 1.6 : 1)) });
  const layers: AmbientLayer[] = [];
  if (falling === 'snow') {
    layers.push(tile(snowMarks(at('snow'), heavy, lean, h), h, paint(SNOW[theme]), strip));
  } else if (falling === 'rain') {
    layers.push(tile(rainMarks(at('rain'), heavy, lean, h), h, paint(RAIN[theme]), strip));
  } else if (Math.abs(lean) >= 0.2) {
    layers.push(tile(windMarks(at('wind'), lean, h), h, paint(WIND[theme]), strip));
  }
  if (fog > 0) {
    layers.push(tile(mistMarks(at('mist'), fog, h), h, paint(MIST[theme]), strip));
  }
  return layers;
}

/** The month's marks under this weather. */
export function moodOf(weather: Weather, look: WeatherLook): MotifMood {
  const { falling, heavy, fog } = weather;
  return {
    lean: windLean(weather),
    // Where the weather is drawn over them, the month's marks step back a little.
    strength: (1 - fog * 0.55) * (look === 'print' && falling ? 1 - heavy * 0.45 : 1),
    snow: falling === 'snow' ? 0.4 + heavy * (look === 'print' ? 0.2 : 0.4) : 0,
    wet: falling === 'rain' ? 0.3 + heavy * 0.7 : 0,
    soft: fog
  };
}

/** The sun's wash through cloud: gone under a full overcast, stronger and warmer on a hot clear day. */
function wash(weather: Weather, moment: AmbientMoment): string | null {
  const { sun, theme } = moment;
  if (!moment.light) {
    return null;
  }
  const light = daylight(sun);
  const heat = weather.feels === null ? 0 : Math.min(1, Math.max(0, (weather.feels - 29) / 9));
  const alpha = LIGHT_ALPHA[theme] * light.strength * (1 - weather.cloud * 0.9) * (1 - weather.fog * 0.8) * (1 + heat * 0.4);
  if (alpha <= 0.002) {
    return null;
  }
  const { r, g, b } = oklabToRgb(washColour({ ...light, chroma: light.chroma + heat * 0.05 }, theme));
  return `radial-gradient(ellipse ${130 + heat * 60}% ${light.reach + heat * 40}% at ${light.x}% 0%, `
    + `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)}), rgba(${r}, ${g}, ${b}, 0) 100%)`;
}

/** A style that wears the weather over `base` (a train line's ground, or the month's). */
export function weatherStyle(weather: Weather, look: WeatherLook, base: AmbientStyle = {}): AmbientStyle {
  return {
    ground(moment) {
      const from = base.ground?.(moment) ?? moment.ground;
      const shift = GROUND_SHIFT[moment.theme];
      const { cloud, falling, heavy, fog } = weather;
      const l = from.l + shift.cloud * cloud + (falling ? shift[falling] * (0.5 + heavy / 2) : 0) + shift.fog * fog + shift.cold * frost(weather);
      const [lo, hi] = GROUND_LIMIT[moment.theme];
      const colour = 1 - Math.max(cloud * 0.22, fog * 0.4);
      return { l: Math.min(hi, Math.max(lo, l)), a: from.a * colour, b: from.b * colour };
    },
    wash: moment => wash(weather, moment),
    layers: moment => [
      ...frostLayers(frost(weather), moment.theme),
      ...airLayers(weather, look, moment.theme),
      ...motifLayers(moment, moodOf(weather, look))
    ]
  };
}
