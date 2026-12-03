import { describe, expect, it } from 'vitest';
import { linenTexture, plasterTexture, surfacesFor } from './surface-texture';

const decode = (image: string) => decodeURIComponent(image.slice('url("data:image/svg+xml,'.length, -2));
const seedsIn = (svg: string) => [...svg.matchAll(/seed='(\d+)'/g)].map(match => Number(match[1]));

describe('surface textures', () => {
  it('draws the same surface for the same stop', () => {
    expect(plasterTexture(40380, 'light')).toBe(plasterTexture(40380, 'light'));
    expect(linenTexture(40380, 'dark')).toBe(linenTexture(40380, 'dark'));
  });

  it('gives every stop its own wall and its own cloth', () => {
    expect(plasterTexture(40380, 'light')).not.toBe(plasterTexture(40390, 'light'));
    expect(linenTexture(40380, 'light')).not.toBe(linenTexture(40390, 'light'));
  });

  it('marks a dark ground in white and a light ground in black', () => {
    expect(decode(plasterTexture(1, 'light'))).toContain("values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1");
    expect(decode(plasterTexture(1, 'dark'))).toContain("values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0");
    expect(decode(linenTexture(1, 'light'))).toContain("values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1");
  });

  it('tiles without a seam', () => {
    for (const svg of [decode(plasterTexture(3, 'light')), decode(linenTexture(3, 'light'))]) {
      const turbulence = svg.match(/<feTurbulence[^>]*>/g) ?? [];
      expect(turbulence.length).toBe(2);
      for (const node of turbulence) {
        expect(node).toContain("stitchTiles='stitch'");
      }
    }
  });

  it('keeps noise seeds small enough for every renderer', () => {
    for (let seed = 0; seed < 300; seed += 7) {
      for (const value of [...seedsIn(decode(plasterTexture(seed, 'light'))), ...seedsIn(decode(linenTexture(seed, 'dark')))]) {
        expect(value).toBeGreaterThan(0);
        expect(value).toBeLessThanOrEqual(9000);
      }
    }
  });

  it('weaves the linen from two layers running across each other', () => {
    const frequencies = [...decode(linenTexture(8, 'light')).matchAll(/baseFrequency='([\d.]+) ([\d.]+)'/g)];
    expect(frequencies.length).toBe(2);
    const [weft, warp] = frequencies.map(match => [Number(match[1]), Number(match[2])]);
    // One layer is stretched along x, the other along y, by the same amount.
    expect(weft[1]).toBeGreaterThan(weft[0] * 20);
    expect(warp).toEqual([weft[1], weft[0]]);
  });

  it('is only ever an encoded SVG data URI', () => {
    for (const image of Object.values(surfacesFor(12, 'dark')).concat(Object.values(surfacesFor(12, 'light')))) {
      expect(image.startsWith('url("data:image/svg+xml,')).toBe(true);
      expect(image.slice(5, -2)).not.toMatch(/["\\\n<>#]/);
    }
  });

  it('picks light marks for the dark theme and dark marks for the light one', () => {
    expect(surfacesFor(5, 'dark').plaster).toBe(plasterTexture(5, 'light'));
    expect(surfacesFor(5, 'light').linen).toBe(linenTexture(5, 'dark'));
  });
});
