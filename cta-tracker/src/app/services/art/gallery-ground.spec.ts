import { describe, expect, it } from 'vitest';
import { galleryGround, wallThroughPlaster } from './gallery-ground';
import { relativeLuminance, wallColour } from './art-paint';
import { PLASTER_COVER } from '../texture/surface-texture';

describe('wallThroughPlaster', () => {
  it('darkens a light wall by the plaster’s average coat of black', () => {
    const wall = wallColour(null, 'light');
    const seen = wallThroughPlaster(wall, 'light');
    expect(relativeLuminance(seen)).toBeLessThan(relativeLuminance(wall));
    expect(seen.r).toBe(Math.round(wall.r * (1 - PLASTER_COVER.dark)));
  });

  it('lightens a dark wall by the plaster’s average coat of white', () => {
    const wall = wallColour(null, 'dark');
    const seen = wallThroughPlaster(wall, 'dark');
    expect(relativeLuminance(seen)).toBeGreaterThan(relativeLuminance(wall));
    expect(seen.g).toBe(Math.round(wall.g * (1 - PLASTER_COVER.light) + 255 * PLASTER_COVER.light));
  });

  it('is what galleryGround hands the page as its flat colour', () => {
    const ground = galleryGround('stop', null, 'light');
    expect(ground.wallSeen).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
    expect(ground.wallSeen).not.toBe(ground.wall);
  });
});
