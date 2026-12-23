// The weather over Chicago as the page needs it: how grey the sky is, what is falling, how hard the
// wind blows and from where, and how cold it feels. Read from one National Weather Service
// observation (api.weather.gov, free, no key). Angular-free so it is unit-testable.

export type Falling = 'rain' | 'snow';

export interface Weather {
  /** 0 clear, 1 overcast. */
  cloud: number;
  /** What is coming down, or null. */
  falling: Falling | null;
  /** How hard it is coming down, 0 to 1. */
  heavy: number;
  /** 0 none, 1 thick. */
  fog: number;
  thunder: boolean;
  /** Wind speed in km/h, gusts counted. */
  wind: number;
  /** Where the wind comes from, degrees clockwise from north, or null when calm or variable. */
  windFrom: number | null;
  /** How cold or hot it feels, in Celsius, or null when the station did not say. */
  feels: number | null;
}

/** Nothing going on: the page as it looks with no weather at all. */
export const CALM: Weather = {
  cloud: 0, falling: null, heavy: 0, fog: 0, thunder: false, wind: 0, windFrom: null, feels: null
};

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ramp = (lo: number, hi: number, v: number) => clamp((v - lo) / (hi - lo));

// ---- Reading the station's answer ----

/** Midway, then O'Hare for when Midway has nothing usable. The lakefront station reports no sky or precipitation. */
export const STATIONS = ['KMDW', 'KORD'] as const;

/** A station's newest observation. The service sends CORS headers and asks browsers for no key. */
export const observationUrl = (station: string) => `https://api.weather.gov/stations/${station}/observations/latest`;

/** METAR sky cover, in eighths of the sky turned into a share. */
const COVER: Record<string, number> = { SKC: 0, CLR: 0, FEW: 0.2, SCT: 0.45, BKN: 0.8, OVC: 1, VV: 1 };
const HEAVY: Record<string, number> = { light: 0.35, heavy: 1 };
const SNOW = new Set(['snow', 'snow_grains', 'snow_pellets', 'ice_crystals']);
const RAIN = new Set(['rain', 'drizzle', 'freezing_rain', 'freezing_drizzle', 'ice_pellets', 'hail']);
const FOG = new Set(['fog', 'fog_mist', 'freezing_fog', 'haze', 'smoke']);

/** An observation older than this says nothing about the wait outside now. */
export const STALE_AFTER_MS = 2 * 60 * 60_000;

interface Quantity { value?: number | null }

/** The station's own words for the sky ("Light Snow and Windy"), for the readings that leave the codes out. */
function readWords(text: string) {
  const near = /in vicinity|nearby/i.test(text);
  const heavy = /heavy/i.test(text) ? 1 : /light|flurries|drizzle/i.test(text) ? 0.35 : 0.65;
  return {
    cloud: /mostly cloudy/i.test(text) ? 0.8 : /partly/i.test(text) ? 0.45 : /few|mostly clear/i.test(text) ? 0.2
      : /cloudy|overcast/i.test(text) ? 1 : 0,
    snow: !near && /snow|flurries|blizzard/i.test(text) ? heavy : 0,
    rain: !near && /rain|drizzle|showers|sleet|ice pellets|thunderstorm/i.test(text) && !/snow/i.test(text) ? heavy : 0,
    fog: /fog|mist|haze|smoke/i.test(text),
    thunder: !near && /thunderstorm/i.test(text)
  };
}

/** One observation as weather, or null when it is missing, malformed or too old. */
export function readObservation(raw: unknown, now: number): { weather: Weather; at: number } | null {
  const p = (raw as { properties?: Record<string, unknown> } | null)?.properties;
  const at = Date.parse(String(p?.['timestamp'] ?? ''));
  if (!p || !Number.isFinite(at) || now - at > STALE_AFTER_MS) {
    return null;
  }
  const num = (key: string) => {
    const value = (p[key] as Quantity | undefined)?.value;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const list = <T>(key: string) => (Array.isArray(p[key]) ? p[key] as T[] : []);

  const words = readWords(String(p['textDescription'] ?? ''));
  const layers = list<{ amount?: string }>('cloudLayers');
  if (!layers.length && !p['textDescription'] && num('temperature') === null) {
    return null; // The station is up but its instruments are not.
  }
  const here = list<{ intensity?: string | null; weather?: string; inVicinity?: boolean }>('presentWeather')
    .filter(w => !w.inVicinity);
  const strength = (set: Set<string>) =>
    Math.max(0, ...here.filter(w => set.has(w.weather ?? '')).map(w => HEAVY[w.intensity ?? ''] ?? 0.65));
  const snow = strength(SNOW) || words.snow;
  const rain = strength(RAIN) || words.rain;
  // Nothing falls out of a clear sky, whatever the cloud reading missed.
  const cloud = Math.max(snow + rain > 0 ? 0.8 : 0,
    ...(layers.length ? layers.map(l => COVER[l.amount ?? ''] ?? 0) : [words.cloud]));
  const seen = num('visibility');
  const foggy = here.some(w => FOG.has(w.weather ?? '')) || words.fog;

  return {
    at,
    weather: {
      cloud,
      falling: snow > 0 ? 'snow' : rain > 0 ? 'rain' : null,
      heavy: snow > 0 ? snow : rain,
      // Falling snow and rain cut how far you can see too, so distance counts as fog only on its own.
      fog: foggy && snow + rain === 0 ? 1 - ramp(800, 9000, seen ?? 3000) * 0.7 : 0,
      thunder: here.some(w => w.weather === 'thunderstorms') || words.thunder,
      wind: Math.max(num('windSpeed') ?? 0, (num('windGust') ?? 0) * 0.8),
      windFrom: num('windDirection'),
      feels: num('windChill') ?? num('heatIndex') ?? num('temperature')
    }
  };
}

// ---- What the page takes from it ----

/**
 * Which way and how far marks lean, -1 to 1. The page faces north, as the sun's light already does:
 * the lake is on the right, so a wind off the lake leans everything left. Below a breeze nothing
 * moves; a gale leans all the way. A wind from due north or south still leans by half, since it is
 * just as windy.
 */
export function windLean({ wind, windFrom }: Weather): number {
  if (windFrom === null) {
    return 0;
  }
  const east = -Math.sin((windFrom * Math.PI) / 180);
  const side = east < -0.05 ? -1 : 1;
  return side * Math.max(0.55, Math.abs(east)) * ramp(10, 55, wind);
}

/** How far the frost has crept in, 0 to 1: none until it feels like 23°F, all of it by -4°F. */
export const frost = ({ feels }: Weather) => (feels === null ? 0 : ramp(-3, -20, feels));

// ---- Words, for Settings and screen readers ----

const FROM = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const mph = (kmh: number) => Math.round(kmh / 1.609);
const fahrenheit = (c: number) => Math.round(c * 1.8 + 32);

/** "Light snow, feels like 19°F, wind off the lake at 18 mph". */
export function weatherWords(weather: Weather): string {
  const { falling, heavy, fog, thunder, cloud, wind, windFrom, feels } = weather;
  const size = heavy < 0.5 ? 'Light ' : heavy > 0.85 ? 'Heavy ' : '';
  const sky = thunder ? 'Thunderstorm'
    : falling ? (size + falling).replace(/^./, c => c.toUpperCase())
    : fog > 0.4 ? 'Fog'
    : cloud > 0.85 ? 'Overcast' : cloud > 0.6 ? 'Mostly cloudy' : cloud > 0.1 ? 'Partly cloudy' : 'Clear';
  const parts = [sky];
  if (feels !== null) {
    parts.push(`feels like ${fahrenheit(feels)}°F`);
  }
  if (wind >= 10 && windFrom !== null) {
    const from = FROM[Math.round(windFrom / 45) % 8];
    parts.push(`${/east/.test(from) ? 'wind off the lake' : `${from} wind`} at ${mph(wind)} mph`);
  }
  return parts.join(', ');
}

// ---- Samples, for trying the page on in Settings ----

const sample = (name: string, weather: Partial<Weather>) => ({ name, weather: { ...CALM, ...weather } });

/** Days to try the page on, each at the strength Chicago really gets. */
export const WEATHER_SAMPLES: readonly { name: string; weather: Weather }[] = [
  sample('Clear', { feels: 18 }),
  sample('Overcast', { cloud: 1, wind: 8, windFrom: 265, feels: 6 }),
  sample('Windy', { cloud: 0.2, wind: 50, windFrom: 265, feels: 14 }),
  sample('Wind off the lake', { cloud: 0.6, wind: 42, windFrom: 60, feels: 5 }),
  sample('Rain', { cloud: 1, falling: 'rain', heavy: 0.5, wind: 18, windFrom: 70, feels: 9 }),
  sample('Thunderstorm', { cloud: 1, falling: 'rain', heavy: 1, thunder: true, wind: 52, windFrom: 250, feels: 26 }),
  sample('Snow', { cloud: 1, falling: 'snow', heavy: 0.5, wind: 24, windFrom: 60, feels: -5 }),
  sample('Snowstorm', { cloud: 1, falling: 'snow', heavy: 1, wind: 58, windFrom: 300, feels: -14 }),
  sample('Bitter cold', { wind: 20, windFrom: 290, feels: -24 }),
  sample('Fog', { cloud: 1, fog: 0.9, wind: 5, windFrom: 90, feels: 4 }),
  sample('Hot', { wind: 8, windFrom: 220, feels: 39 })
];
