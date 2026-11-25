import type { Action } from './reducer';
import type { TemplateNode } from './types';

/** Smallest side of a shape in world units. There is no maximum. */
export const MIN_SIZE = 0.25;

/** Compass names with y pointing up: 'n' is the top edge (largest y). */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: Handle[] = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];

/** Direction of a handle: sx/sy are -1, 0 or +1 along x and y. */
export function handleDir(h: Handle): { sx: number; sy: number } {
  return { sx: h.includes('e') ? 1 : h.includes('w') ? -1 : 0, sy: h.includes('n') ? 1 : h.includes('s') ? -1 : 0 };
}

export interface Box { x: number; y: number; w: number; h: number }

/**
 * New box when `handle` of `node` is dragged to world point `p`. The opposite side stays fixed.
 * A corner keeps the aspect ratio unless `free` (Shift); an edge stretches one dimension.
 */
export function resizeFromHandle(node: TemplateNode, handle: Handle, p: [number, number], free: boolean): Box {
  const { sx, sy } = handleDir(handle);
  let w = node.w;
  let h = node.h;
  if (sx !== 0) w = Math.max(MIN_SIZE, sx * (p[0] - (node.x - (sx * node.w) / 2)));
  if (sy !== 0) h = Math.max(MIN_SIZE, sy * (p[1] - (node.y - (sy * node.h) / 2)));
  if (sx !== 0 && sy !== 0 && !free) {
    const s = Math.max(w / node.w, h / node.h, MIN_SIZE / node.w, MIN_SIZE / node.h);
    w = node.w * s;
    h = node.h * s;
  }
  return {
    x: sx === 0 ? node.x : node.x - (sx * node.w) / 2 + (sx * w) / 2,
    y: sy === 0 ? node.y : node.y - (sy * node.h) / 2 + (sy * h) / 2,
    w, h,
  };
}

/** Back to the catalog size around the same centre. */
export function resetSizeAction(node: TemplateNode, shape: { w: number; h: number }): Action {
  return { type: 'resizeNode', id: node.id, x: node.x, y: node.y, w: shape.w, h: shape.h };
}
