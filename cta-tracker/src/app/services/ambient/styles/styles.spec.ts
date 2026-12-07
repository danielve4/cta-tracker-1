import { describe, expect, it } from 'vitest';
import { AmbientTheme, hexToRgb } from '../ambient';
import { DARK_GROUND_MAX_LUMINANCE, LIGHT_GROUND_MIN_LUMINANCE, relativeLuminance } from '../../art/art-paint';
import { AMBIENT_DEMOS, DEFAULT_AMBIENT_DEMO, ambientDemo } from './index';
import { contourMarks, nearestDirection } from './drifting-lines';
import { tideLine } from './rising-tide';

const DAY = 86_400_000;
const BOTH = { months: true, daylight: true };
const THEMES: AmbientTheme[] = ['dark', 'light'];
/** One layer per image: split on the commas that start a new image, not those inside a gradient. */
const layerCount = (texture: string) => texture.split(/,\s*(?=url\(|linear-gradient\(|radial-gradient\()/).length;

describe('background demos', () => {
  it('have unique ids, and an unknown id falls back to the first', () => {
    const ids = AMBIENT_DEMOS.map(d => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ambientDemo('gone-style').id).toBe(DEFAULT_AMBIENT_DEMO);
  });

  it('keep every ground inside the arrivals wall\'s luminance bounds, all year, day and night', () => {
    for (const demo of AMBIENT_DEMOS) {
      for (let ms = Date.parse('2026-01-01T18:00:00Z'); ms < Date.parse('2027-01-01T00:00:00Z'); ms += DAY / 2) {
        for (const theme of THEMES) {
          const lum = relativeLuminance(hexToRgb(demo.page(ms, theme, BOTH).ground));
          if (theme === 'dark') {
            expect(lum).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
          } else {
            expect(lum).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
          }
        }
      }
    }
  });

  it('give one repeat, size and position per layer', () => {
    for (const demo of AMBIENT_DEMOS) {
      for (const ms of [Date.parse('2026-12-07T18:00:00Z'), Date.parse('2026-06-08T04:00:00Z')]) {
        for (const theme of THEMES) {
          const page = demo.page(ms, theme, BOTH);
          const layers = layerCount(page.texture);
          expect(page.repeat.split(',').length).toBe(layers);
          if (page.size) { expect(page.size.split(',').length).toBe(layers); }
          if (page.position) { expect(page.position.split(',').length).toBe(layers); }
          expect(page.texture).not.toContain('NaN');
        }
      }
    }
  });
});

describe('Drifting Lines', () => {
  it('finds a seamless direction within a few degrees of any angle', () => {
    for (let angle = 0; angle < 180; angle++) {
      const d = nearestDirection(angle);
      const off = Math.abs(d.angle - angle) % 180;
      expect(Math.min(off, 180 - off)).toBeLessThan(5);
    }
  });

  it('draws lines with no gaps in the numbers', () => {
    for (const angle of [0, 33, 90, 137]) {
      expect(contourMarks(angle, 0.5)).not.toContain('NaN');
    }
  });
});

describe('Rising Tide', () => {
  it('starts at the bottom on the 15th and reaches the top by the next', () => {
    expect(tideLine(0)).toBe(100);
    expect(tideLine(1)).toBe(0);
    expect(tideLine(0.5)).toBe(50);
  });
});
