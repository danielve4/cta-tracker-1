import { describe, expect, it } from 'vitest';
import { AmbientTheme, ambientMoment, ambientPage, layerCss } from './ambient';
import { MONTH_MOTIFS_STYLE, motifLayers } from './month-motifs';

const BOTH = { months: true, daylight: true };
const THEMES: AmbientTheme[] = ['dark', 'light'];
/** One layer per image: split on the commas that start a new image, not those inside a gradient. */
const layerCount = (texture: string) => texture.split(/,\s*(?=url\(|linear-gradient\(|radial-gradient\()/).length;
/** Noon in Chicago on the 1st of each month of 2026. */
const FIRSTS = Array.from({ length: 12 }, (_, m) => Date.UTC(2026, m, 1, 18));

describe('Month Motifs', () => {
  it('draws a pattern in every month, in both themes, with no gaps in the numbers', () => {
    for (const ms of FIRSTS) {
      for (const theme of THEMES) {
        const layers = motifLayers(ambientMoment(ms, theme, BOTH));
        expect(layers.length).toBeGreaterThan(0);
        for (const layer of layers) {
          expect(layer.image).toMatch(/^url\(/);
          expect(layer.image).not.toContain('NaN');
        }
      }
    }
  });

  it('shows only the month it is truest in on the 15th', () => {
    expect(motifLayers(ambientMoment(Date.UTC(2026, 6, 15, 18), 'dark', BOTH)).length).toBe(1);
  });

  it('goes with the Months switch', () => {
    expect(motifLayers(ambientMoment(FIRSTS[0], 'dark', { months: false, daylight: true }))).toEqual([]);
  });

  it('gives the page one repeat per layer', () => {
    for (const ms of [Date.parse('2026-12-07T18:00:00Z'), Date.parse('2026-06-08T04:00:00Z')]) {
      for (const theme of THEMES) {
        const css = layerCss(ambientPage(ms, theme, BOTH, MONTH_MOTIFS_STYLE).layers);
        expect(css.repeat.split(',').length).toBe(layerCount(css.texture));
      }
    }
  });
});
