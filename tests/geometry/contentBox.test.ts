import { describe, it, expect } from 'vitest';
import { alphaInsets, contentRect } from '../../src/geometry/contentBox';

/** A w x h RGBA image, transparent except for the opaque rectangle [x0, x1) x [y0, y1). */
function image(w: number, h: number, x0: number, y0: number, x1: number, y1: number, alpha = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[(y * w + x) * 4 + 3] = alpha;
  return data;
}

describe('alphaInsets', () => {
  it('measures the transparent margins as fractions of the image', () => {
    expect(alphaInsets(image(100, 50, 10, 5, 80, 40), 100, 50)).toEqual({ left: 0.1, top: 0.1, right: 0.2, bottom: 0.2 });
  });
  it('an image filled to its edges has no margins', () => {
    expect(alphaInsets(image(10, 10, 0, 0, 10, 10), 10, 10)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });
  it('ignores pixels that are almost transparent (soft shadows, anti-aliasing)', () => {
    const data = image(10, 10, 2, 2, 8, 8);
    data[3] = 4; // one faint pixel in the corner
    expect(alphaInsets(data, 10, 10)).toEqual({ left: 0.2, top: 0.2, right: 0.2, bottom: 0.2 });
  });
  it('a fully transparent image gives no measurement', () => {
    expect(alphaInsets(image(10, 10, 0, 0, 0, 0), 10, 10)).toBeNull();
  });
});

describe('contentRect', () => {
  const node = { x: 10, y: 20, w: 4, h: 2 };
  it('is the whole shape box without insets', () => {
    expect(contentRect(node, undefined)).toEqual({ x: 10, y: 20, w: 4, h: 2 });
  });
  it('shrinks the box; the top inset is at the top in world units (y up)', () => {
    // left 0.25 and right 0 of 4 -> 1..4 of width, centre moves right by 0.5; top 0.5 and bottom 0 of 2 -> lower half.
    expect(contentRect(node, { left: 0.25, top: 0.5, right: 0, bottom: 0 })).toEqual({ x: 10.5, y: 19.5, w: 3, h: 1 });
  });
});
