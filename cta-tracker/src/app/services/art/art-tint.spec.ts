import { describe, expect, it } from 'vitest';
import { Artwork } from './art-catalog';
import { MIN_TINT_SATURATION, artTint, artWash } from './art-tint';

function work(color: Artwork['color'], lqip = 'data:image/gif;base64,R0lGODlhBQAFAPQAAA=='): Artwork {
  return {
    id: 1, title: 'Work', artist: null, date: null, imageId: 'image', width: 800, height: 600,
    alt: 'A picture.', lqip, color
  };
}

describe('artTint', () => {
  it('has nothing to lend without a work', () => {
    expect(artTint(null)).toBeNull();
    expect(artTint(undefined)).toBeNull();
  });

  it('refuses a grey', () => {
    expect(artTint(work({ h: 0, s: 0, l: 46 }))).toBeNull();
    expect(artTint(work({ h: 48, s: MIN_TINT_SATURATION - 1, l: 50 }))).toBeNull();
    expect(artTint(work({ h: 48, s: MIN_TINT_SATURATION, l: 50 }))).not.toBeNull();
  });

  it('keeps the hue and passes a mid colour through', () => {
    expect(artTint(work({ h: 197, s: 44, l: 40 }))).toBe('hsl(197 44% 40%)');
  });

  it('pulls a pale or very dark colour into the band white text reads on', () => {
    expect(artTint(work({ h: 44, s: 62, l: 92 }))).toBe('hsl(44 62% 46%)');
    expect(artTint(work({ h: 15, s: 88, l: 12 }))).toBe('hsl(15 70% 32%)');
  });

  it('lifts a weak colour so the tint still reads as one', () => {
    expect(artTint(work({ h: 250, s: 22, l: 40 }))).toBe('hsl(250 35% 40%)');
  });
});

describe('artWash', () => {
  it('wraps the placeholder as a CSS image', () => {
    expect(artWash(work({ h: 0, s: 0, l: 0 }))).toBe('url("data:image/gif;base64,R0lGODlhBQAFAPQAAA==")');
  });

  it('returns nothing without a work', () => {
    expect(artWash(null)).toBeNull();
  });

  it('never passes on anything but an image data URI', () => {
    for (const lqip of ['', 'https://example.com/x.gif', 'data:text/html;base64,AAAA',
      'data:image/gif;base64,AAAA"); background: url("https://example.com']) {
      expect(artWash(work({ h: 0, s: 0, l: 0 }, lqip))).toBeNull();
    }
  });
});
