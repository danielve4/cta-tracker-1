import { describe, expect, it } from 'vitest';
import { CALM, STALE_AFTER_MS, frost, readObservation, weatherWords, windLean } from './weather';

const NOW = Date.parse('2026-12-23T06:30:00Z');
const value = (v: number | null, unitCode = 'wmoUnit:degC') => ({ unitCode, value: v, qualityControl: 'V' });

/** An answer shaped as api.weather.gov sends one. */
const answer = (properties: Record<string, unknown>) => ({
  type: 'Feature',
  properties: {
    timestamp: '2026-12-23T05:53:00+00:00',
    textDescription: 'Clear',
    presentWeather: [],
    cloudLayers: [{ base: value(null), amount: 'CLR' }],
    temperature: value(2),
    windSpeed: value(0),
    windGust: value(null),
    windDirection: value(null),
    visibility: value(16090),
    windChill: value(null),
    heatIndex: value(null),
    ...properties
  }
});
const read = (properties: Record<string, unknown>) => readObservation(answer(properties), NOW)?.weather;

describe('readObservation', () => {
  it('reads a clear, still day as nothing going on', () => {
    expect(read({})).toEqual({ ...CALM, feels: 2 });
  });

  it('reads snow, how hard it falls and the wind behind it', () => {
    const weather = read({
      textDescription: 'Heavy Snow and Breezy',
      presentWeather: [{ intensity: 'heavy', modifier: null, weather: 'snow', rawString: '+SN' }],
      cloudLayers: [{ base: value(300), amount: 'OVC' }],
      windSpeed: value(33), windGust: value(60), windDirection: value(60), windChill: value(-13), temperature: value(-5),
      visibility: value(800)
    });
    expect(weather).toEqual({ cloud: 1, falling: 'snow', heavy: 1, fog: 0, thunder: false, wind: 48, windFrom: 60, feels: -13 });
  });

  it('takes the greyest of the cloud layers', () => {
    expect(read({ cloudLayers: [{ amount: 'FEW' }, { amount: 'BKN' }, { amount: 'SCT' }] })?.cloud).toBe(0.8);
  });

  it('never drops rain out of a clear sky', () => {
    expect(read({ presentWeather: [{ intensity: 'light', weather: 'rain' }] })).toMatchObject({ falling: 'rain', heavy: 0.35, cloud: 0.8 });
  });

  it('leaves out weather that is only nearby', () => {
    const weather = read({
      textDescription: 'Thunderstorm in Vicinity',
      presentWeather: [{ intensity: null, weather: 'thunderstorms', inVicinity: true }]
    });
    expect(weather).toMatchObject({ falling: null, thunder: false });
  });

  it('goes by the station\'s words when it sends no codes', () => {
    expect(read({ textDescription: 'Light Rain and Fog/Mist', presentWeather: [], cloudLayers: [] }))
      .toMatchObject({ falling: 'rain', heavy: 0.35, cloud: 0.8, fog: 0 });
    expect(read({ textDescription: 'Mostly Cloudy', cloudLayers: [] })?.cloud).toBe(0.8);
    expect(read({ textDescription: 'Cloudy', cloudLayers: [] })?.cloud).toBe(1);
  });

  it('thickens fog as you can see less far', () => {
    const fog = (visibility: number) => read({ textDescription: 'Fog', presentWeather: [{ intensity: null, weather: 'fog' }], visibility: value(visibility) })!.fog;
    expect(fog(400)).toBe(1);
    expect(fog(400)).toBeGreaterThan(fog(3000));
    expect(fog(9500)).toBeCloseTo(0.3);
  });

  it('feels as the station says it feels, else as warm as it is', () => {
    expect(read({ temperature: value(33), heatIndex: value(39) })?.feels).toBe(39);
    expect(read({ temperature: value(null) })?.feels).toBeNull();
  });

  it('says nothing for an old, empty or malformed answer', () => {
    expect(readObservation(answer({}), NOW + STALE_AFTER_MS)).toBeNull();
    expect(readObservation(answer({ textDescription: '', cloudLayers: [], temperature: value(null) }), NOW)).toBeNull();
    for (const raw of [null, undefined, 'down', {}, { properties: {} }, { properties: { timestamp: 'soon' } }]) {
      expect(readObservation(raw, NOW)).toBeNull();
    }
  });
});

describe('windLean', () => {
  const lean = (wind: number, windFrom: number | null) => windLean({ ...CALM, wind, windFrom });

  it('leans away from the lake, which is on the right', () => {
    expect(lean(40, 90)).toBeLessThan(0);
    expect(lean(40, 270)).toBeGreaterThan(0);
  });

  it('is still below a breeze and never past all the way', () => {
    expect(lean(8, 270)).toBe(0);
    expect(lean(8, 90)).toBeCloseTo(0);
    expect(lean(120, 270)).toBeCloseTo(1);
    expect(lean(40, null)).toBe(0);
  });

  it('counts a wind from due north or south too', () => {
    for (const from of [0, 180, 360]) {
      expect(Math.abs(lean(55, from))).toBeGreaterThanOrEqual(0.55);
    }
  });
});

describe('frost', () => {
  it('comes in with the cold and not before', () => {
    const at = (feels: number | null) => frost({ ...CALM, feels });
    expect(at(null)).toBe(0);
    expect(at(-2)).toBe(0);
    expect(at(-10)).toBeGreaterThan(0);
    expect(at(-25)).toBe(1);
  });
});

describe('weatherWords', () => {
  it('says what is outside in a rider\'s units', () => {
    expect(weatherWords({ ...CALM, cloud: 1, falling: 'snow', heavy: 0.35, wind: 29, windFrom: 60, feels: -7 }))
      .toBe('Light snow, feels like 19°F, wind off the lake at 18 mph');
    expect(weatherWords({ ...CALM, cloud: 1, wind: 31.5, windFrom: 180, feels: 13 }))
      .toBe('Overcast, feels like 55°F, south wind at 20 mph');
    expect(weatherWords(CALM)).toBe('Clear');
  });
});
