import { describe, expect, it } from 'vitest';
import {
  AmbientTheme, LIGHT_ALPHA, ambientGround, ambientMoment, ambientPage, daylight, layerCss, lineGroundStyle, oklabToRgb,
  washColour, washedLuminance
} from './ambient';
import { MONTH_MOTIFS_STYLE } from './month-motifs';
import { AIR_TILE, airKey, airMotion, weatherStyle } from './weather-style';
import { CALM, WEATHER_SAMPLES, Weather, windLean } from '../weather/weather';
import { DARK_GROUND_MAX_LUMINANCE, LIGHT_GROUND_MIN_LUMINANCE, LINE_COLOURS, relativeLuminance } from '../art/art-paint';

const BOTH = { months: true, daylight: true };
const THEMES: AmbientTheme[] = ['dark', 'light'];
/** Every second hour of the 1st and the 15th of each month of 2026. */
const HOURS = Array.from({ length: 12 }, (_, m) => [1, 15].flatMap(day =>
  Array.from({ length: 12 }, (_, h) => Date.UTC(2026, m, day, h * 2)))).flat();
const NOON = Date.UTC(2026, 11, 23, 18);
const day = (name: string) => WEATHER_SAMPLES.find(s => s.name === name)!.weather;
const airOf = (weather: Weather, theme: AmbientTheme = 'dark') =>
  weatherStyle(weather, MONTH_MOTIFS_STYLE).layers!(ambientMoment(NOON, theme, BOTH)).filter(l => l.air);

describe('the page in any weather', () => {
  const styles = [MONTH_MOTIFS_STYLE, ...Object.values(LINE_COLOURS).map(line => lineGroundStyle(line, MONTH_MOTIFS_STYLE))];

  it('keeps every ink readable, in every month, hour, line and weather', () => {
    let [darkest, palest] = [1, 0];
    // The sun once per hour and theme: working it out again for each of the 100,000 pages is most of the wait.
    const moments = HOURS.flatMap(ms => THEMES.map(theme => ambientMoment(ms, theme, BOTH)));
    const suns = moments.map(({ sun, theme }) => ({ strength: daylight(sun).strength, wash: oklabToRgb(washColour(daylight(sun), theme)) }));
    for (const { weather } of WEATHER_SAMPLES) {
      for (const base of styles) {
        const style = weatherStyle(weather, base);
        moments.forEach((moment, i) => {
          const rgb = oklabToRgb(style.ground!(moment));
          // The wash as strong as it ever gets under this sky, a hot clear day's extra included.
          const alpha = LIGHT_ALPHA[moment.theme] * suns[i].strength * 1.4 * (1 - weather.cloud * 0.9);
          const seen = [relativeLuminance(rgb), washedLuminance(rgb, suns[i].wash, alpha)];
          if (moment.theme === 'dark') {
            palest = Math.max(palest, ...seen);
          } else {
            darkest = Math.min(darkest, ...seen);
          }
        });
      }
    }
    expect(palest).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
    expect(darkest).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
  });

  it('draws whole, valid layers', () => {
    for (const { weather } of WEATHER_SAMPLES) {
      for (const theme of THEMES) {
        const { layers } = ambientPage(NOON, theme, BOTH, weatherStyle(weather, MONTH_MOTIFS_STYLE));
        const css = layerCss(layers);
        expect(css.texture).not.toMatch(/NaN|undefined|Infinity/);
        for (const list of [css.repeat, css.position, css.size]) {
          expect(list.split(',').length).toBe(layers.length);
        }
      }
    }
  });

  it('is the page as it was on a clear, still day', () => {
    for (const ms of HOURS) {
      for (const theme of THEMES) {
        const plain = ambientPage(ms, theme, BOTH, MONTH_MOTIFS_STYLE);
        const calm = ambientPage(ms, theme, BOTH, weatherStyle(CALM, MONTH_MOTIFS_STYLE));
        expect(JSON.stringify(calm) === JSON.stringify(plain)).toBe(true);
      }
    }
  });

  it('keeps to the switches: no month pattern and no sun of its own', () => {
    const drawn = weatherStyle(day('Snow'), MONTH_MOTIFS_STYLE).layers!(ambientMoment(NOON, 'dark', { months: false, daylight: true }));
    expect(drawn.every(l => l.air || l.repeat === 'no-repeat')).toBe(true);
    expect(ambientGround(NOON, 'dark', { months: true, daylight: false }, weatherStyle(day('Clear'))).light).toBeNull();
  });
});

describe('what is drawn', () => {
  it('puts in the air what is in the air', () => {
    expect(airOf(day('Clear'))).toHaveLength(0);
    expect(airOf(day('Overcast'))).toHaveLength(0);
    for (const name of ['Windy', 'Wind off the lake', 'Rain', 'Thunderstorm', 'Snow', 'Snowstorm', 'Fog']) {
      expect(airOf(day(name))).toHaveLength(1);
    }
  });

  it('names the air exactly when it draws some', () => {
    for (const { weather } of WEATHER_SAMPLES) {
      expect(airKey(weather) !== '').toBe(airOf(weather).length > 0);
    }
  });

  it('grows frost only in the cold', () => {
    const frosted = (weather: Weather) => weatherStyle(weather).layers!(ambientMoment(NOON, 'light', { months: false, daylight: false }))
      .filter(l => l.repeat === 'no-repeat').length;
    expect(frosted(day('Rain'))).toBe(0);
    expect(frosted(day('Bitter cold'))).toBe(2);
  });

  it('takes the sun\'s light away under a full overcast', () => {
    const wash = (weather: Weather) => ambientGround(NOON, 'light', BOTH, weatherStyle(weather)).light;
    const alpha = (css: string | null) => (css ? Number(/([\d.]+)\), rgba/.exec(css)![1]) : 0);
    expect(alpha(wash(day('Overcast')))).toBeLessThan(alpha(wash(day('Clear'))) * 0.15);
  });

  it('stays small enough to hand to the page', () => {
    for (const { weather } of WEATHER_SAMPLES) {
      const { layers } = ambientPage(NOON, 'dark', BOTH, weatherStyle(weather, MONTH_MOTIFS_STYLE));
      expect(layers.reduce((sum, l) => sum + l.image.length, 0)).toBeLessThan(250_000);
    }
  });
});

describe('airMotion', () => {
  it('starts whole tiles away, so it stops exactly where the page draws it', () => {
    for (const { weather } of WEATHER_SAMPLES) {
      const { dx, dy, seconds } = airMotion(weather);
      expect(Math.abs(dx % AIR_TILE.w)).toBe(0);
      expect(Math.abs(dy % AIR_TILE.h)).toBe(0);
      expect(seconds).toBeLessThanOrEqual(4);
    }
  });

  it('comes from above, and from the side the wind does', () => {
    for (const { weather } of WEATHER_SAMPLES.filter(s => s.weather.falling)) {
      const { dx, dy } = airMotion(weather);
      expect(dy).toBeLessThan(0);
      expect(dx * windLean(weather)).toBeLessThanOrEqual(0);
    }
  });
});
