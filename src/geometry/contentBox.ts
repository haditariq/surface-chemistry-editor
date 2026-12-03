import type { TemplateNode } from '../model/types';

/** Transparent margins of a shape picture, as fractions of its box (top = the picture's top edge). */
export type Insets = { left: number; top: number; right: number; bottom: number };

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Margins of an RGBA image whose alpha is at most `threshold` (faint shadows and anti-aliasing do not count).
 * Null when nothing is visible. */
export function alphaInsets(data: Uint8ClampedArray, w: number, h: number, threshold = 8): Insets | null {
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] <= threshold) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  return { left: round(x0 / w), top: round(y0 / h), right: round((w - 1 - x1) / w), bottom: round((h - 1 - y1) / h) };
}

/**
 * The visible part of a shape in world units (centre and size; y points up). Without insets, the whole box.
 * Not rounded: the handles are drawn here and resizeFromHandle computes the same box, so they must agree exactly.
 */
export function contentRect(node: Pick<TemplateNode, 'x' | 'y' | 'w' | 'h'>, insets: Insets | undefined): { x: number; y: number; w: number; h: number } {
  if (!insets) return { x: node.x, y: node.y, w: node.w, h: node.h };
  const w = node.w * (1 - insets.left - insets.right);
  const h = node.h * (1 - insets.top - insets.bottom);
  return {
    x: node.x - node.w / 2 + node.w * insets.left + w / 2,
    y: node.y + node.h / 2 - node.h * insets.top - h / 2,
    w,
    h,
  };
}
