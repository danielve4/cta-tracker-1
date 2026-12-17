import { describe, expect, it } from 'vitest';
import { FRAME_MAT, FRAME_MOULD, galleryFrame, galleryRoom } from './art-frame';

describe('galleryFrame', () => {
  it('fills the width for a wide work on a phone, with the picture about 89% of it', () => {
    const room = galleryRoom(390, 844);
    const frame = galleryFrame(4, 3, room.width, room.height);
    expect(frame.width).toBeLessThanOrEqual(room.width + 1);
    const picture = frame.width - 2 * (frame.mould + frame.mat + frame.bevel);
    expect(picture / frame.width).toBeGreaterThan(0.86);
    expect(picture / frame.width).toBeLessThan(0.92);
  });

  it('keeps the work in proportion', () => {
    const frame = galleryFrame(1000, 500, 300, 400);
    const around = 2 * (frame.mould + frame.mat + frame.bevel);
    expect((frame.width - around) / (frame.height - around)).toBeCloseTo(2, 1);
  });

  it('is held to the room height for a tall work', () => {
    const frame = galleryFrame(300, 900, 470, 300);
    expect(frame.height).toBeLessThanOrEqual(301);
    expect(frame.width).toBeLessThan(frame.height);
  });

  it('gives a tall and a wide work the same frame when their long sides match', () => {
    const wide = galleryFrame(3, 2, 300, 300);
    const tall = galleryFrame(2, 3, 300, 300);
    expect(tall.mould).toBe(wide.mould);
    expect(tall.mat).toBe(wide.mat);
  });

  it('never draws the moulding thinner than 4 px or the depth under 8 px', () => {
    const frame = galleryFrame(1, 1, 10, 10);
    expect(frame.mould).toBeGreaterThanOrEqual(4);
    expect(frame.depth).toBeGreaterThanOrEqual(8);
  });

  it('reads a work with no size as square', () => {
    const frame = galleryFrame(0, 0, 300, 300);
    expect(frame.width).toBe(frame.height);
  });

  it('keeps the mat wider than the moulding', () => {
    expect(FRAME_MAT).toBeGreaterThan(FRAME_MOULD);
  });
});

describe('galleryRoom', () => {
  it('follows the dialog, which stops at 560 px', () => {
    expect(galleryRoom(390, 800)).toEqual({ width: 306, height: 400 });
    expect(galleryRoom(1200, 800).width).toBe(500);
  });
});
