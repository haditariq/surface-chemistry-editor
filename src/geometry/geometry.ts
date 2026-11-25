import { HANDLES, handleDir } from '../model/resize';
import type { Handle } from '../model/resize';
import type { Bond, Doc, TemplateNode, Vec } from '../model/types';

export interface Rect { x0: number; y0: number; x1: number; y1: number }

export function nodeRect(n: TemplateNode): Rect {
  return { x0: n.x - n.w / 2, y0: n.y - n.h / 2, x1: n.x + n.w / 2, y1: n.y + n.h / 2 };
}

export function anchorWorld(n: TemplateNode, anchor: Vec): Vec {
  return [n.x + anchor[0], n.y + anchor[1]];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** World point -> anchor relative to the node centre, clamped inside the rect. */
export function worldToAnchor(n: TemplateNode, p: Vec): Vec {
  return [clamp(p[0] - n.x, -n.w / 2, n.w / 2), clamp(p[1] - n.y, -n.h / 2, n.h / 2)];
}

/** Parameter t in [0,1] along inside->toward where the segment leaves the rect. */
function exitT(r: Rect, inside: Vec, toward: Vec): number {
  const d: Vec = [toward[0] - inside[0], toward[1] - inside[1]];
  let t = 1;
  if (d[0] > 0) t = Math.min(t, (r.x1 - inside[0]) / d[0]);
  else if (d[0] < 0) t = Math.min(t, (r.x0 - inside[0]) / d[0]);
  if (d[1] > 0) t = Math.min(t, (r.y1 - inside[1]) / d[1]);
  else if (d[1] < 0) t = Math.min(t, (r.y0 - inside[1]) / d[1]);
  return Math.max(0, t);
}

export function visibleSegment(doc: Doc, bond: Bond): [Vec, Vec] | null {
  const from = doc.templates.find((n) => n.id === bond.from.node);
  const to = doc.templates.find((n) => n.id === bond.to.node);
  if (!from || !to) return null;
  const p = anchorWorld(from, bond.from.anchor);
  const q = anchorWorld(to, bond.to.anchor);
  const ta = exitT(nodeRect(from), p, q);
  const tb = exitT(nodeRect(to), q, p);
  if (ta >= 1 - tb) return null; // visible length <= 0
  const at = (t: number): Vec => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  return [at(ta), at(1 - tb)];
}

const inRect = (r: Rect, p: Vec) => p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.y0 && p[1] <= r.y1;

export function hitNode(doc: Doc, p: Vec): string | null {
  for (let i = doc.templates.length - 1; i >= 0; i--) {
    if (inRect(nodeRect(doc.templates[i]), p)) return doc.templates[i].id;
  }
  return null;
}

/** World position of a resize handle: corners and edge midpoints of the shape box. */
export function handlePoint(n: TemplateNode, h: Handle): Vec {
  const { sx, sy } = handleDir(h);
  return [n.x + (sx * n.w) / 2, n.y + (sy * n.h) / 2];
}

/** The handle within `tol` (world units) of p; corners win over edge midpoints on tiny shapes. */
export function hitHandle(n: TemplateNode, p: Vec, tol: number): Handle | null {
  for (const h of HANDLES) {
    const q = handlePoint(n, h);
    if (Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol) return h;
  }
  return null;
}

function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2, 0, 1);
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function hitBond(doc: Doc, p: Vec, tol: number): string | null {
  for (let i = doc.bonds.length - 1; i >= 0; i--) {
    const seg = visibleSegment(doc, doc.bonds[i]);
    if (seg && distToSegment(p, seg[0], seg[1]) <= tol) return doc.bonds[i].id;
  }
  return null;
}

export function hitLabel(doc: Doc, p: Vec, sizes: Map<string, { w: number; h: number }>): string | null {
  for (let i = doc.labels.length - 1; i >= 0; i--) {
    const l = doc.labels[i];
    const n = doc.templates.find((t) => t.id === l.node);
    const s = sizes.get(l.id);
    if (!n || !s) continue;
    const x = n.x + l.offset[0];
    const y = n.y + l.offset[1];
    if (inRect({ x0: x, y0: y - s.h / 2, x1: x + s.w, y1: y + s.h / 2 }, p)) return l.id;
  }
  return null;
}

/** Nodes fully contained in the rectangle spanned by corners a and b (any order). */
export function nodesInRect(doc: Doc, a: Vec, b: Vec): string[] {
  const x0 = Math.min(a[0], b[0]);
  const x1 = Math.max(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  const y1 = Math.max(a[1], b[1]);
  return doc.templates
    .filter((n) => {
      const r = nodeRect(n);
      return r.x0 >= x0 && r.x1 <= x1 && r.y0 >= y0 && r.y1 <= y1;
    })
    .map((n) => n.id);
}

const DECORATED = new Set(['singleUp', 'singleDown', 'singleUpDown', 'doubleCisTrans', 'dative']);

/**
 * Segment to draw for a bond. Plain-line types run anchor to anchor so the shapes
 * (drawn on top) hide the ends; decorated types keep the visible part so their
 * heads and wedges are not hidden.
 */
export function bondDrawSegment(doc: Doc, bond: Bond): [Vec, Vec] | null {
  const from = doc.templates.find((n) => n.id === bond.from.node);
  const to = doc.templates.find((n) => n.id === bond.to.node);
  if (!from || !to) return null;
  if (DECORATED.has(bond.type)) {
    return visibleSegment(doc, bond) ?? [anchorWorld(from, bond.from.anchor), anchorWorld(to, bond.to.anchor)];
  }
  return [anchorWorld(from, bond.from.anchor), anchorWorld(to, bond.to.anchor)];
}
