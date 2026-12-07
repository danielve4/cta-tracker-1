import { describe, expect, it } from 'vitest';
import { DARK_GROUND_MAX_LUMINANCE, LIGHT_GROUND_MIN_LUMINANCE, relativeLuminance } from '../../art/art-paint';
import { ambientPage, hexToRgb, oklabToRgb } from '../ambient';

const ON = { months: true, daylight: true };
import {
  SEASON_STYLES, dayOfYear, daylightHours, grainAt, horizonAt, lakeFields, markState, noonElevation,
  seasonGround, seasonPosition, windowLight
} from './seasons';

const chicago = (iso: string) => Date.parse(iso);
const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const lum = (o: Parameters<typeof oklabToRgb>[0]) => relativeLuminance(oklabToRgb(o));

describe('the seasonal year', () => {
  it('counts days in Chicago, not UTC', () => {
    // 11:30 pm on Dec 31 in Chicago is already Jan 1 in UTC.
    expect(dayOfYear(chicago('2027-01-01T05:30:00Z'))).toBe(365);
    expect(dayOfYear(chicago('2027-01-01T06:30:00Z'))).toBe(1);
  });

  it('sits on each season at its peak', () => {
    expect(seasonPosition(20)).toMatchObject({ from: 'winter', t: 0, hue: 240 });
    expect(seasonPosition(201)).toMatchObject({ from: 'summer', t: 0, hue: 95 });
  });

  it('passes from fall to winter through a dusk plum, not through green', () => {
    const december = seasonPosition(341).hue;
    expect(december).toBeGreaterThan(280);
    expect(december).toBeLessThan(340);
  });

  it('barely moves in a day, and clearly in two months', () => {
    let biggestStep = 0;
    for (let d = 1; d <= 365; d++) {
      biggestStep = Math.max(biggestStep, hueGap(seasonPosition(d).hue, seasonPosition((d % 365) + 1).hue));
    }
    expect(biggestStep).toBeLessThan(3);
    for (let d = 1; d <= 365; d += 15) {
      expect(hueGap(seasonPosition(d).hue, seasonPosition(((d + 60 - 1) % 365) + 1).hue)).toBeGreaterThan(25);
    }
  });

  it('knows how long Chicago\'s days are and how high the noon sun gets', () => {
    expect(daylightHours(355)).toBeCloseTo(9.1, 0);
    expect(daylightHours(172)).toBeCloseTo(15.2, 0);
    expect(noonElevation(355)).toBeCloseTo(24.7, 0);
    expect(noonElevation(172)).toBeCloseTo(71.6, 0);
  });
});

describe('every ground stays inside the arrivals wall\'s luminance bounds', () => {
  it('for the season colour on both themes, all year', () => {
    for (let d = 1; d <= 365; d++) {
      const { hue } = seasonPosition(d);
      expect(lum(seasonGround(hue, 'dark'))).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
      expect(lum(seasonGround(hue, 'light'))).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
      for (const theme of ['dark', 'light'] as const) {
        const { sky, lake } = lakeFields(d, theme);
        for (const field of [sky, lake]) {
          if (theme === 'dark') {
            expect(lum(field)).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
          } else {
            expect(lum(field)).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
          }
        }
      }
    }
  });

  it('for the flat colour each style hands the browser bars, every few hours of the year', () => {
    for (let t = chicago('2027-01-01T06:00:00Z'); t < chicago('2028-01-01T06:00:00Z'); t += 7 * 3_600_000 + 13 * 60_000) {
      for (const style of SEASON_STYLES) {
        const dark = relativeLuminance(hexToRgb(ambientPage(t, 'dark', ON, style).ground));
        const light = relativeLuminance(hexToRgb(ambientPage(t, 'light', ON, style).ground));
        expect(dark).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
        expect(light).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
      }
    }
  });
});

describe('lake horizon', () => {
  it('gives the sky a strip in December and most of the screen in June', () => {
    expect(horizonAt(355)).toBeCloseTo(0.3, 1);
    expect(horizonAt(172)).toBeCloseTo(0.72, 1);
  });

  it('moves under half a percent of the screen a day', () => {
    for (let d = 1; d < 365; d++) {
      expect(Math.abs(horizonAt(d + 1) - horizonAt(d))).toBeLessThan(0.005);
    }
  });
});

describe('window light', () => {
  const sun = (azimuth: number, elevation = 20) => ({ azimuth, elevation });

  it('comes in on the left in the morning and has crossed to the right by evening', () => {
    expect(windowLight(100, sun(100)).at).toBeLessThan(windowLight(100, sun(260)).at);
  });

  it('is gone at night', () => {
    expect(windowLight(100, sun(0, -20)).strength).toBe(0);
  });

  it('slants low in winter and steep in summer', () => {
    // The morning gradient angle is 180 minus the shafts' slant from horizontal.
    const winter = 180 - windowLight(355, sun(90)).angle;
    const summer = 180 - windowLight(172, sun(90)).angle;
    expect(winter).toBeLessThan(30);
    expect(summer).toBeGreaterThan(65);
  });
});

describe('morphing marks', () => {
  it('are ice crystals at the coldest and flowers at the warmest', () => {
    expect(markState(20)).toMatchObject({ from: 'crystal', t: 0 });
    expect(markState(201)).toMatchObject({ from: 'flower', t: 0 });
  });

  it('turn into leaves through the fall and slip lower as it runs', () => {
    expect(markState(300).from).toBe('leaf');
    expect(markState(350).fall).toBeGreaterThan(markState(300).fall);
  });
});

describe('grain direction', () => {
  it('runs vertical in winter and horizontal in fall', () => {
    const winter = grainAt(20);
    const fall = grainAt(293);
    expect(winter.x / winter.y).toBeGreaterThan(5);
    expect(fall.y / fall.x).toBeGreaterThan(5);
  });
});

describe('the demo list', () => {
  it('has four styles with their own ids', () => {
    expect(new Set(SEASON_STYLES.map(s => s.id)).size).toBe(4);
  });

  it('gives each style one repeat per layer', () => {
    const t = chicago('2027-04-20T15:00:00Z');
    for (const style of SEASON_STYLES) {
      const { texture, repeat } = ambientPage(t, 'dark', ON, style);
      expect(texture.split(/,\s*(?=url\(|linear-gradient\()/).length).toBe(repeat.split(', ').length);
    }
  });
});
