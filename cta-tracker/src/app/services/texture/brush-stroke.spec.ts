import { describe, expect, it } from 'vitest';
import {
  DRY_AT_MINUTES, MIN_LOAD, arrivalMark, brushStroke, hatchLines, pencilHatch, strokeLoad, strokePaths
} from './brush-stroke';
import { seedFrom, seededRandom } from './seeded-random';

const decode = (image: string) => decodeURIComponent(image.slice('url("data:image/svg+xml,'.length, -2));

/** Total horizontal run of every band, which is how much of the box the paint covers. */
function coverage(paths: string[]): number {
  return paths.reduce((sum, path) => {
    const xs = [...path.matchAll(/[ML](-?[\d.]+) /g)].map(match => Number(match[1]));
    return sum + Math.max(...xs) - Math.min(...xs);
  }, 0);
}

describe('seeds', () => {
  it('gives the same sequence for the same seed', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('stays inside [0, 1)', () => {
    const random = seededRandom(7);
    for (let i = 0; i < 500; i++) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('spreads neighbouring ids apart', () => {
    expect(seedFrom('Red:912')).not.toBe(seedFrom('Red:913'));
    expect(Math.abs(seedFrom('Red:912') - seedFrom('Red:913'))).toBeGreaterThan(1000);
  });
});

describe('strokeLoad', () => {
  it('is fully loaded for a train that is due or a minute out', () => {
    expect(strokeLoad(0)).toBe(1);
    expect(strokeLoad(1)).toBe(1);
  });

  it('runs dry as the wait grows and never below the floor', () => {
    const loads = [1, 3, 6, 10, 15, 20, DRY_AT_MINUTES, 40].map(strokeLoad);
    for (let i = 1; i < loads.length; i++) {
      expect(loads[i]).toBeLessThanOrEqual(loads[i - 1]);
    }
    expect(loads[loads.length - 1]).toBe(MIN_LOAD);
    expect(strokeLoad(DRY_AT_MINUTES)).toBe(MIN_LOAD);
  });

  it('moves in steps, so the stroke is not redrawn on every tick', () => {
    const levels = new Set(Array.from({ length: 60 }, (_, minutes) => strokeLoad(minutes)));
    expect(levels.size).toBeLessThanOrEqual(9);
    expect(levels.size).toBeGreaterThanOrEqual(5);
  });

  it('takes a middle load when nobody knows the wait', () => {
    expect(strokeLoad(null)).toBe(0.5);
    expect(strokeLoad(NaN)).toBe(0.5);
  });
});

describe('strokePaths', () => {
  it('draws the same stroke for the same seed and load', () => {
    expect(strokePaths({ seed: 9, load: 0.6, aspect: 7 })).toEqual(strokePaths({ seed: 9, load: 0.6, aspect: 7 }));
  });

  it('draws a different stroke for a different seed', () => {
    expect(strokePaths({ seed: 9, load: 1, aspect: 7 })).not.toEqual(strokePaths({ seed: 10, load: 1, aspect: 7 }));
  });

  it('leaves more of the ground showing as the brush runs dry', () => {
    // Averaged over seeds: any one stroke is ragged, the trend is what matters.
    const mean = (load: number) => {
      let total = 0;
      for (let seed = 1; seed <= 40; seed++) {
        total += coverage(strokePaths({ seed, load, aspect: 7 }));
      }
      return total / 40;
    };
    expect(mean(1)).toBeGreaterThan(mean(0.5));
    expect(mean(0.5)).toBeGreaterThan(mean(0.2));
  });

  it('breaks a dry stroke into more pieces than a loaded one', () => {
    const pieces = (load: number) => {
      let total = 0;
      for (let seed = 1; seed <= 40; seed++) {
        total += strokePaths({ seed, load, aspect: 7 }).length;
      }
      return total;
    };
    expect(pieces(0.2)).toBeGreaterThan(pieces(1));
  });

  it('keeps every point inside the box', () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const load of [0.2, 0.6, 1]) {
        for (const aspect of [7, 15]) {
          const points = strokePaths({ seed, load, aspect })
            .flatMap(path => [...path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)]);
          const xs = points.map(point => Number(point[1]));
          const ys = points.map(point => Number(point[2]));
          expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
          expect(Math.max(...xs)).toBeLessThanOrEqual(24 * aspect);
          expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
          expect(Math.max(...ys)).toBeLessThanOrEqual(24);
        }
      }
    }
  });

  it('always paints something, however dry', () => {
    for (let seed = 1; seed <= 200; seed++) {
      expect(strokePaths({ seed, load: 0, aspect: 7 }).length).toBeGreaterThan(0);
    }
  });
});

describe('marks as CSS images', () => {
  it('wraps a stroke as an SVG data URI that nothing can break out of', () => {
    const image = brushStroke({ seed: 3, load: 1, aspect: 7 });
    expect(image.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(image.endsWith('")')).toBe(true);
    // Encoded whole: nothing is left that could end the quoted url() early.
    expect(image.slice(5, -2)).not.toMatch(/["\\\n<>#]/);
    expect(decode(image)).toContain("viewBox='0 0 168 24'");
  });

  it('hatches a scheduled run in separate pencil lines', () => {
    const lines = hatchLines({ seed: 5, aspect: 7 });
    expect(lines.length).toBeGreaterThan(20);
    for (const line of lines) {
      expect(line.d).toMatch(/^M[\d.]+ [\d.]+Q[\d.]+ [\d.]+ [\d.]+ [\d.]+$/);
      expect(line.pressure).toBeGreaterThanOrEqual(0.7);
      expect(line.pressure).toBeLessThanOrEqual(1);
    }
    expect(decode(pencilHatch({ seed: 5, aspect: 7 }))).toContain("fill='none'");
  });
});

describe('arrivalMark', () => {
  it('gives a train the same stroke while its load holds', () => {
    expect(arrivalMark('Red:912', 'paint', 9, 7)).toBe(arrivalMark('Red:912', 'paint', 9, 7));
  });

  it('gives two trains different strokes', () => {
    expect(arrivalMark('Red:912', 'paint', 9, 7)).not.toBe(arrivalMark('Red:913', 'paint', 9, 7));
  });

  it('redraws a train\'s stroke as it gets closer', () => {
    expect(arrivalMark('Red:912', 'paint', 20, 7)).not.toBe(arrivalMark('Red:912', 'paint', 2, 7));
  });

  it('hatches a scheduled run the same way whatever its wait', () => {
    const far = arrivalMark('Blue:101', 'pencil', 25, 7);
    expect(far).toBe(arrivalMark('Blue:101', 'pencil', 4, 7));
    expect(far).not.toBe(arrivalMark('Blue:101', 'paint', 4, 7));
  });
});
