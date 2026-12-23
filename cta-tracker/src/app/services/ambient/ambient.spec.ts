import { describe, expect, it } from 'vitest';
import {
  AmbientTheme, LIGHT_ALPHA, MONTH_COLOURS, ambientGround, ambientPage, chicagoDay, daylight, daylightWords,
  hexToRgb, layerCss, lineGroundStyle, monthBlend, monthWeights, monthWords, oklabToRgb, rgbToOklch, sunPosition, washColour, washedLuminance, yearPosition
} from './ambient';
import { DARK_GROUND_MAX_LUMINANCE, LIGHT_GROUND_MIN_LUMINANCE, LINE_COLOURS, relativeLuminance } from '../art/art-paint';
import { MONTH_MOTIFS_STYLE } from './month-motifs';

const DAY = 86_400_000;
/** Noon in Chicago (18:00 UTC in winter, 17:00 in summer; either is close enough to noon here). */
const chicagoNoon = (date: string) => Date.parse(`${date}T18:00:00Z`);
const BOTH = { months: true, daylight: true };
const THEMES: AmbientTheme[] = ['dark', 'light'];

describe('monthWeights', () => {
  it('is exactly a month on its 15th', () => {
    expect(monthWeights({ year: 2026, month: 3, day: 15 })).toEqual({ from: 2, to: 3, t: 0 });
  });

  it('is between December and January over New Year', () => {
    const first = monthWeights({ year: 2027, month: 1, day: 1 });
    expect(first.from).toBe(11);
    expect(first.to).toBe(0);
    expect(first.t).toBeCloseTo(17 / 31);
  });

  it('moves the same small step every day and never jumps', () => {
    let previous = monthWeights(chicagoDay(chicagoNoon('2026-01-01')));
    for (let ms = chicagoNoon('2026-01-02'); ms < chicagoNoon('2027-01-02'); ms += DAY) {
      const now = monthWeights(chicagoDay(ms));
      const before = yearPosition(previous);
      const after = yearPosition(now);
      const step = (after - before + 1) % 1;
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(1 / 12 / 27);
      previous = now;
    }
  });
});

describe('the ground', () => {
  it('changes by at most a couple of levels a day', () => {
    for (const theme of THEMES) {
      let previous = hexToRgb(ambientGround(chicagoNoon('2026-01-01'), theme, BOTH).colour);
      for (let ms = chicagoNoon('2026-01-02'); ms < chicagoNoon('2027-01-01'); ms += DAY) {
        const now = hexToRgb(ambientGround(ms, theme, BOTH).colour);
        for (const channel of ['r', 'g', 'b'] as const) {
          expect(Math.abs(now[channel] - previous[channel])).toBeLessThanOrEqual(2);
        }
        previous = now;
      }
    }
  });

  // Checked on the paint, as gallery-contrast.spec.ts checks the arrivals wall: the plaster is marks, not a coat.
  it('stays inside the arrivals wall\'s luminance bounds every hour of the year, the sun\'s light included', () => {
    for (let ms = Date.parse('2026-01-01T00:00:00Z'); ms < Date.parse('2027-01-01T00:00:00Z'); ms += 3_600_000) {
      for (const theme of THEMES) {
        const { colour } = ambientGround(ms, theme, BOTH);
        const seen = hexToRgb(colour);
        const light = daylight(sunPosition(ms));
        // The wash is a radial gradient: its centre is the brightest point the page can show.
        const worst = washedLuminance(seen, oklabToRgb(washColour(light, theme)), LIGHT_ALPHA[theme] * light.strength);
        if (theme === 'dark') {
          expect(Math.max(relativeLuminance(seen), worst)).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
        } else {
          expect(Math.min(relativeLuminance(seen), worst)).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
        }
      }
    }
  });

  it('never passes through grey between two months, even ones with nearly opposite hues', () => {
    for (let from = 0; from < 12; from++) {
      const to = (from + 1) % 12;
      for (let t = 0; t <= 1; t += 0.1) {
        const { a, b } = monthBlend(from, to, t, 'dark');
        const floor = Math.min(MONTH_COLOURS[from].chroma, MONTH_COLOURS[to].chroma) * 0.02;
        expect(Math.hypot(a, b)).toBeGreaterThanOrEqual(floor - 1e-9);
      }
    }
  });

  it('is the theme\'s neutral when the month colours are off', () => {
    const { colour } = ambientGround(chicagoNoon('2026-07-15'), 'dark', { months: false, daylight: false });
    const { r, g, b } = hexToRgb(colour);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(1);
  });

  it('has twelve months with their own hues next to each other', () => {
    expect(MONTH_COLOURS).toHaveLength(12);
    for (let i = 0; i < 12; i++) {
      const next = MONTH_COLOURS[(i + 1) % 12];
      const gap = Math.abs(((MONTH_COLOURS[i].hue - next.hue + 540) % 360) - 180);
      expect(gap).toBeGreaterThan(25);
    }
  });
});

describe('sunPosition', () => {
  it('puts the sun where it is over the Loop', () => {
    // Summer solstice, solar noon is about 12:50 CDT.
    expect(sunPosition(Date.parse('2026-06-21T17:50:00Z')).elevation).toBeCloseTo(71.6, 0);
    // Winter solstice, solar noon is about 11:50 CST.
    expect(sunPosition(Date.parse('2026-12-21T17:50:00Z')).elevation).toBeCloseTo(24.7, 0);
    // Sunrise on December 7 is about 7:05 CST, in the southeast.
    const sunrise = sunPosition(Date.parse('2026-12-07T13:05:00Z'));
    expect(Math.abs(sunrise.elevation)).toBeLessThan(2);
    expect(sunrise.azimuth).toBeGreaterThan(110);
    expect(sunrise.azimuth).toBeLessThan(130);
  });
});

describe('daylight', () => {
  it('comes from the lake side in the morning and the west in the evening', () => {
    const morning = daylight(sunPosition(Date.parse('2026-12-07T15:00:00Z')));
    const evening = daylight(sunPosition(Date.parse('2026-12-07T21:30:00Z')));
    expect(morning.x).toBeGreaterThan(70);
    expect(evening.x).toBeLessThan(30);
  });

  it('is warmer when the sun is low', () => {
    const low = daylight({ elevation: 3, azimuth: 120 });
    const high = daylight({ elevation: 60, azimuth: 180 });
    expect(low.chroma).toBeGreaterThan(high.chroma * 2);
  });

  it('is gone at night, and the ground sits darker', () => {
    const night = Date.parse('2026-12-08T04:00:00Z');
    const noon = Date.parse('2026-12-07T18:00:00Z');
    expect(daylight(sunPosition(night)).strength).toBe(0);
    expect(ambientGround(night, 'dark', BOTH).light).toBeNull();
    const lum = (ms: number) => relativeLuminance(hexToRgb(ambientGround(ms, 'dark', BOTH).colour));
    expect(lum(night)).toBeLessThan(lum(noon));
  });
});

describe('ambientPage', () => {
  it('gives one repeat per layer', () => {
    for (const ms of [Date.parse('2026-12-07T18:00:00Z'), Date.parse('2026-12-08T04:00:00Z')]) {
      const { layers } = ambientPage(ms, 'light', BOTH);
      const css = layerCss(layers);
      expect(css.texture.split(/,\s*(?=url\(|linear-gradient\(|radial-gradient\()/).length).toBe(layers.length);
      for (const list of [css.repeat, css.position, css.size]) expect(list.split(',').length).toBe(layers.length);
    }
  });
});

describe('words', () => {
  it('names where the page is in the year', () => {
    expect(monthWords({ from: 10, to: 11, t: 0.73 })).toBe('Oak brown, turning to Fir (73% there)');
    expect(monthWords({ from: 2, to: 3, t: 0 })).toBe('River green, at its truest today');
  });

  it('names the light', () => {
    expect(daylightWords({ elevation: -20, azimuth: 300 })).toMatch(/^Night/);
    expect(daylightWords({ elevation: 1, azimuth: 120 })).toMatch(/^Sunrise/);
    expect(daylightWords({ elevation: 1, azimuth: 240 })).toMatch(/^Sunset/);
  });
});

describe('lineGroundStyle', () => {
  const ms = Date.UTC(2026, 11, 7, 18);

  it('keeps every line inside the arrivals wall\'s luminance bounds at any hour', () => {
    for (const line of Object.values(LINE_COLOURS)) {
      for (let hour = 0; hour < 24; hour += 3) {
        const at = ms + hour * 3_600_000;
        const dark = ambientPage(at, 'dark', { months: true, daylight: true }, lineGroundStyle(line));
        const light = ambientPage(at, 'light', { months: true, daylight: true }, lineGroundStyle(line));
        expect(relativeLuminance(hexToRgb(dark.ground))).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
        expect(relativeLuminance(hexToRgb(light.ground))).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
      }
    }
  });

  it('takes the line\'s hue, not the month\'s', () => {
    const red = rgbToOklch(hexToRgb(ambientPage(ms, 'light', { months: true, daylight: false }, lineGroundStyle(LINE_COLOURS['Red'])).ground));
    const blue = rgbToOklch(hexToRgb(ambientPage(ms, 'light', { months: true, daylight: false }, lineGroundStyle(LINE_COLOURS['Blue'])).ground));
    expect(Math.abs(red.h - rgbToOklch(LINE_COLOURS['Red']).h)).toBeLessThan(15);
    expect(Math.abs(blue.h - rgbToOklch(LINE_COLOURS['Blue']).h)).toBeLessThan(15);
  });

  it('keeps the base style\'s pattern', () => {
    const page = ambientPage(ms, 'dark', { months: true, daylight: false }, lineGroundStyle(LINE_COLOURS['G'], MONTH_MOTIFS_STYLE));
    const plain = ambientPage(ms, 'dark', { months: true, daylight: false }, MONTH_MOTIFS_STYLE);
    expect(layerCss(page.layers).repeat).toBe(layerCss(plain.layers).repeat);
    expect(page.ground).not.toBe(plain.ground);
  });
});
