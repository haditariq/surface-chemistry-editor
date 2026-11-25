import { nodeRect } from '../geometry/geometry';
import type { Doc, Vec } from './types';

/**
 * A spot for a new w x h shape near `centre` that overlaps nothing: the centre itself if free, otherwise
 * stepped one unit at a time down and to the right until it is. Pure and deterministic.
 */
export function freeSpot(doc: Doc, centre: Vec, w: number, h: number): Vec {
  const rects = doc.templates.map(nodeRect);
  const free = (x: number, y: number) => rects.every((r) =>
    !(x - w / 2 < r.x1 && x + w / 2 > r.x0 && y - h / 2 < r.y1 && y + h / 2 > r.y0));
  for (let k = 0; k < 500; k++) {
    const p: Vec = [centre[0] + k, centre[1] - k];
    if (free(p[0], p[1])) return p;
  }
  return centre;
}
