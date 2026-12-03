import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Artwork, parseArtCatalog } from './art-catalog';
import {
  DARK_GROUND_MAX_LUMINANCE, GalleryTheme, LIGHT_GROUND_MIN_LUMINANCE, LINE_COLOURS, PAINT_CONTRAST, Rgb,
  busPaint, contrastRatio, linePaint, relativeLuminance, wallColour
} from './art-paint';

// The arrivals screens' colour contrast, checked against the files that ship. The room's colours
// come from three places: arrivals-gallery.css (the sheets and the inks), styles.css (the primary
// ink and CTA's line colours) and art-paint.ts (the walls and the paints). This reads all three
// and checks every pair that meets on screen, so a change to any one of them fails here first.

const TEXT_CONTRAST = 4.5;
const THEMES: GalleryTheme[] = ['dark', 'light'];

const galleryCss = readFileSync('src/app/arrivals-gallery.css', 'utf8');
const globalCss = readFileSync('src/styles.css', 'utf8');

function parseColour(value: string): Rgb {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 };
  }
  const rgb = value.match(/^rgb\((\d+)[ ,]+(\d+)[ ,]+(\d+)\)$/);
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  }
  throw new Error(`Not a plain colour: ${value}`);
}

/** The declarations of the first rule with this exact selector. */
function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) {
    throw new Error(`No rule for ${selector}`);
  }
  return css.slice(start, css.indexOf('}', start));
}

function token(declarations: string, name: string): Rgb {
  const match = declarations.match(new RegExp(`${name}:\\s*([^;]+);`));
  if (!match) {
    throw new Error(`No ${name}`);
  }
  return parseColour(match[1].trim());
}

const gallery: Record<GalleryTheme, string> = {
  dark: block(galleryCss, ':host'),
  light: block(galleryCss, ':host-context([data-theme="light"])')
};
const app: Record<GalleryTheme, string> = {
  dark: block(globalCss, '[data-theme="dark"]'),
  light: block(globalCss, '[data-theme="light"]')
};

function work(h: number, s: number): Artwork {
  return {
    id: 1, title: 'Work', artist: null, date: null, imageId: 'image', width: 1, height: 1,
    alt: '', lqip: '', color: { h, s, l: 50 }
  };
}

/** Every wall the screens can paint: one per hue and saturation, plus the bare one. */
function walls(theme: GalleryTheme): Rgb[] {
  const all = [wallColour(null, theme), token(gallery[theme], '--wall')];
  for (let h = 0; h < 360; h += 5) {
    for (const s of [0, 20, 40, 60, 80, 100]) {
      all.push(wallColour(work(h, s), theme));
    }
  }
  return all;
}

function grounds(theme: GalleryTheme): Rgb[] {
  return [token(gallery[theme], '--sheet'), ...walls(theme)];
}

const worst = (ink: Rgb, on: Rgb[]) => Math.min(...on.map(ground => contrastRatio(ink, ground)));

describe('grounds', () => {
  it('stay inside the luminance bounds the paints are computed against', () => {
    for (const ground of grounds('dark')) {
      expect(relativeLuminance(ground)).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
    }
    for (const ground of grounds('light')) {
      expect(relativeLuminance(ground)).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
    }
  });

  it('hold for every work in the shipped catalog', () => {
    const catalog = parseArtCatalog(JSON.parse(readFileSync('src/assets/art/catalog.json', 'utf8')));
    expect(catalog).not.toBeNull();
    for (const piece of Object.values(catalog!.works)) {
      expect(relativeLuminance(wallColour(piece, 'dark'))).toBeLessThanOrEqual(DARK_GROUND_MAX_LUMINANCE);
      expect(relativeLuminance(wallColour(piece, 'light'))).toBeGreaterThanOrEqual(LIGHT_GROUND_MIN_LUMINANCE);
    }
  });
});

describe('ink', () => {
  it.each(THEMES)('reads at 4.5:1 on every sheet and wall (%s)', theme => {
    const inks = {
      primary: token(app[theme], '--text-primary'),
      secondary: token(gallery[theme], '--text-secondary'),
      tertiary: token(gallery[theme], '--text-tertiary'),
      delayed: token(gallery[theme], '--note-delayed'),
      scheduled: token(gallery[theme], '--note-scheduled')
    };
    for (const [name, ink] of Object.entries(inks)) {
      expect(worst(ink, grounds(theme)), `${name} on ${theme}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  it('keeps secondary text stronger than tertiary', () => {
    for (const theme of THEMES) {
      const sheet = [token(gallery[theme], '--sheet')];
      expect(worst(token(gallery[theme], '--text-secondary'), sheet))
        .toBeGreaterThan(worst(token(gallery[theme], '--text-tertiary'), sheet));
    }
  });
});

describe('paint', () => {
  const rgb = (css: string) => parseColour(css.replace(/(\d) (?=\d)/g, '$1, '));

  it.each(THEMES)('shows at 3:1 for every line (%s)', theme => {
    for (const line of Object.keys(LINE_COLOURS)) {
      expect(worst(rgb(linePaint(line, theme)!), grounds(theme)), `${line} on ${theme}`)
        .toBeGreaterThanOrEqual(PAINT_CONTRAST);
    }
  });

  it.each(THEMES)('shows at 3:1 for any colour a bus takes from its artwork (%s)', theme => {
    for (let h = 0; h < 360; h += 10) {
      for (const s of [0, 25, 50, 100]) {
        for (const l of [8, 40, 92]) {
          const paint = rgb(busPaint({ ...work(h, s), color: { h, s, l } }, theme));
          expect(worst(paint, grounds(theme))).toBeGreaterThanOrEqual(PAINT_CONTRAST);
        }
      }
    }
  });

  it.each(THEMES)('shows at 3:1 before the screen has bound one (%s)', theme => {
    expect(worst(token(gallery[theme], '--paint'), grounds(theme))).toBeGreaterThanOrEqual(PAINT_CONTRAST);
  });

  it('uses CTA\'s line colours as styles.css has them', () => {
    const names: Record<string, string> = {
      Red: 'red', Blue: 'blue', Brn: 'brown', G: 'green', Org: 'orange', P: 'purple', Pink: 'pink', Y: 'yellow'
    };
    for (const [line, name] of Object.entries(names)) {
      expect(LINE_COLOURS[line], line).toEqual(token(globalCss, `--cta-${name}`));
    }
  });
});
