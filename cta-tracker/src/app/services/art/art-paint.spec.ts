import { describe, expect, it } from 'vitest';
import { Artwork } from './art-catalog';
import {
  BUS_SLATE, DARK_GROUND_MAX_LUMINANCE, LIGHT_GROUND_MIN_LUMINANCE, LINE_COLOURS, MIN_TINT_SATURATION,
  PAINT_CONTRAST, busPaint, contrastOf, contrastRatio, cssRgb, hslToRgb, linePaint, paintLuminanceLimit,
  paintOn, relativeLuminance, rgbToHsl, wallColour, wallPaint
} from './art-paint';

function work(color: Artwork['color']): Artwork {
  return {
    id: 1, title: 'Work', artist: null, date: null, imageId: 'image', width: 800, height: 600,
    alt: 'A picture.', lqip: 'data:image/gif;base64,AAAA', color
  };
}

const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };
const THEMES = ['dark', 'light'] as const;

describe('contrast maths', () => {
  it('matches WCAG at the ends', () => {
    expect(relativeLuminance(BLACK)).toBe(0);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 5);
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
  });

  it('matches a known pair', () => {
    // #767676 on white is the textbook 4.54:1.
    expect(contrastRatio({ r: 118, g: 118, b: 118 }, WHITE)).toBeCloseTo(4.54, 2);
  });

  it('does not care which colour is given first', () => {
    expect(contrastOf(0.2, 0.8)).toBe(contrastOf(0.8, 0.2));
  });

  it('round-trips a colour through HSL', () => {
    for (const colour of [...Object.values(LINE_COLOURS), BUS_SLATE, WHITE, BLACK]) {
      const back = hslToRgb(rgbToHsl(colour));
      expect(Math.abs(back.r - colour.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.g - colour.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.b - colour.b)).toBeLessThanOrEqual(1);
    }
  });

  it('writes a colour CSS can read', () => {
    expect(cssRgb({ r: 1, g: 20, b: 255 })).toBe('rgb(1 20 255)');
  });
});

describe('paintOn', () => {
  it('leaves a colour alone when it already shows', () => {
    // CTA blue is bright enough for a dark wall as it is.
    expect(paintOn(rgbToHsl(LINE_COLOURS['Blue']), 'dark')).toEqual(LINE_COLOURS['Blue']);
    // Brown is dark enough for paper as it is.
    expect(paintOn(rgbToHsl(LINE_COLOURS['Brn']), 'light')).toEqual(LINE_COLOURS['Brn']);
  });

  it('lifts a colour that would sink into a dark wall', () => {
    for (const line of ['Brn', 'P']) {
      const before = relativeLuminance(LINE_COLOURS[line]);
      const after = relativeLuminance(paintOn(rgbToHsl(LINE_COLOURS[line]), 'dark'));
      expect(before).toBeLessThan(paintLuminanceLimit('dark'));
      expect(after).toBeGreaterThanOrEqual(paintLuminanceLimit('dark'));
    }
  });

  it('deepens a colour that would vanish into paper', () => {
    for (const line of ['Y', 'Pink']) {
      const before = relativeLuminance(LINE_COLOURS[line]);
      const after = relativeLuminance(paintOn(rgbToHsl(LINE_COLOURS[line]), 'light'));
      expect(before).toBeGreaterThan(paintLuminanceLimit('light'));
      expect(after).toBeLessThanOrEqual(paintLuminanceLimit('light'));
    }
  });

  it('moves lightness only as far as it has to', () => {
    // Just past the limit, not all the way to white or black.
    const lifted = relativeLuminance(paintOn(rgbToHsl(LINE_COLOURS['Brn']), 'dark'));
    expect(lifted).toBeLessThan(paintLuminanceLimit('dark') + 0.02);
    const deepened = relativeLuminance(paintOn(rgbToHsl(LINE_COLOURS['Y']), 'light'));
    expect(deepened).toBeGreaterThan(paintLuminanceLimit('light') - 0.02);
  });

  it('keeps the hue', () => {
    for (const colour of Object.values(LINE_COLOURS)) {
      for (const theme of THEMES) {
        const hue = rgbToHsl(paintOn(rgbToHsl(colour), theme)).h;
        const drift = Math.abs(hue - rgbToHsl(colour).h);
        expect(Math.min(drift, 360 - drift)).toBeLessThan(4);
      }
    }
  });

  it('clears the limit for any colour at all', () => {
    for (let h = 0; h < 360; h += 15) {
      for (const s of [0, 30, 60, 100]) {
        for (const l of [5, 30, 50, 70, 95]) {
          expect(relativeLuminance(paintOn({ h, s, l }, 'dark'))).toBeGreaterThanOrEqual(paintLuminanceLimit('dark'));
          expect(relativeLuminance(paintOn({ h, s, l }, 'light'))).toBeLessThanOrEqual(paintLuminanceLimit('light'));
        }
      }
    }
  });
});

describe('the limits', () => {
  it('give 3:1 against the worst ground on each theme', () => {
    expect(contrastOf(paintLuminanceLimit('dark'), DARK_GROUND_MAX_LUMINANCE)).toBeCloseTo(PAINT_CONTRAST, 5);
    expect(contrastOf(paintLuminanceLimit('light'), LIGHT_GROUND_MIN_LUMINANCE)).toBeCloseTo(PAINT_CONTRAST, 5);
  });
});

describe('linePaint', () => {
  it('has a paint for every line on both themes', () => {
    for (const line of Object.keys(LINE_COLOURS)) {
      for (const theme of THEMES) {
        expect(linePaint(line, theme)).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
      }
    }
  });

  it('has none for a line CTA has not got', () => {
    expect(linePaint('Teal', 'dark')).toBeNull();
    expect(linePaint('', 'light')).toBeNull();
  });
});

describe('busPaint', () => {
  it('falls back to slate with no work or a grey one', () => {
    const slate = busPaint(null, 'dark');
    expect(busPaint(undefined, 'dark')).toBe(slate);
    expect(busPaint(work({ h: 48, s: MIN_TINT_SATURATION - 1, l: 50 }), 'dark')).toBe(slate);
    expect(busPaint(work({ h: 48, s: MIN_TINT_SATURATION, l: 50 }), 'dark')).not.toBe(slate);
  });

  it('takes the work\'s hue', () => {
    const paint = busPaint(work({ h: 197, s: 44, l: 40 }), 'dark');
    const [r, g, b] = paint.match(/\d+/g)!.map(Number);
    expect(rgbToHsl({ r, g, b }).h).toBeCloseTo(197, -1);
  });

  it('differs between themes when the colour has to move', () => {
    const pale = work({ h: 44, s: 62, l: 92 });
    expect(busPaint(pale, 'dark')).not.toBe(busPaint(pale, 'light'));
  });
});

describe('wallColour', () => {
  it('takes the work\'s hue at a fixed lightness per theme', () => {
    const wall = rgbToHsl(wallColour(work({ h: 210, s: 60, l: 40 }), 'dark'));
    expect(wall.h).toBeCloseTo(210, -1);
    expect(wall.l).toBeCloseTo(11, 0);
    expect(rgbToHsl(wallColour(work({ h: 210, s: 60, l: 40 }), 'light')).l).toBeCloseTo(92, 0);
  });

  it('ignores how light or dark the work is', () => {
    expect(wallColour(work({ h: 30, s: 50, l: 10 }), 'dark')).toEqual(wallColour(work({ h: 30, s: 50, l: 90 }), 'dark'));
  });

  it('gives a grey work a near-neutral wall, with no step in between', () => {
    const grey = rgbToHsl(wallColour(work({ h: 30, s: 4, l: 50 }), 'dark'));
    expect(grey.s).toBeLessThan(6);
    const below = rgbToHsl(wallColour(work({ h: 30, s: 19, l: 50 }), 'dark')).s;
    const above = rgbToHsl(wallColour(work({ h: 30, s: 21, l: 50 }), 'dark')).s;
    expect(above - below).toBeLessThan(4);
  });

  it('caps how saturated a wall gets', () => {
    expect(rgbToHsl(wallColour(work({ h: 0, s: 100, l: 50 }), 'dark')).s).toBeLessThanOrEqual(36);
    expect(rgbToHsl(wallColour(work({ h: 0, s: 100, l: 50 }), 'light')).s).toBeLessThanOrEqual(40);
  });

  it('paints a bare wall when there is no work', () => {
    expect(wallPaint(null, 'dark')).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
    expect(wallPaint(null, 'dark')).toBe(wallPaint(undefined, 'dark'));
    expect(wallPaint(null, 'dark')).not.toBe(wallPaint(null, 'light'));
  });
});
