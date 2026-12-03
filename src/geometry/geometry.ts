import { HANDLES, handleDir } from '../model/resize';
import type { Handle } from '../model/resize';
import type { Bond, BondEnd, Doc, MolAtom, Molecule, TemplateNode, Vec } from '../model/types';
import { contentRect } from './contentBox';
import type { Insets } from './contentBox';
import { bondTypeOrder, labelPull, labelPullback, moleculeAtomLabel, queryDrawing } from './moleculeDrawing';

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

export type ResolvedEnd = { kind: 'shape'; node: TemplateNode } | { kind: 'atom'; atom: MolAtom; molecule: Molecule };

/** What a bond end points at: a shape or an atom of a molecule; null when the id is unknown. */
export function resolveEnd(doc: Doc, end: BondEnd): ResolvedEnd | null {
  const node = doc.templates.find((n) => n.id === end.node);
  if (node) return { kind: 'shape', node };
  for (const molecule of doc.molecules ?? []) {
    const atom = molecule.atoms.find((a) => a.id === end.node);
    if (atom) return { kind: 'atom', atom, molecule };
  }
  return null;
}

const worldOf = (r: ResolvedEnd, end: BondEnd): Vec => (r.kind === 'shape' ? anchorWorld(r.node, end.anchor) : [r.atom.x, r.atom.y]);

/** World point of a bond end: the shape anchor, or the atom position (atom ends ignore the anchor). */
export function endWorld(doc: Doc, end: BondEnd): Vec | null {
  const r = resolveEnd(doc, end);
  return r ? worldOf(r, end) : null;
}

/** Atom id -> summed order of the shape–atom bonds (Doc.bonds) ending on that atom of m; for moleculeDrawing. */
export function externalBondOrders(doc: Doc, m: Molecule): Map<string, number> {
  const ids = new Set(m.atoms.map((a) => a.id));
  const out = new Map<string, number>();
  for (const b of doc.bonds) {
    for (const end of [b.from, b.to]) {
      if (ids.has(end.node)) out.set(end.node, (out.get(end.node) ?? 0) + bondTypeOrder(b.type));
    }
  }
  return out;
}

/** Atom id -> number of shape–atom bonds (Doc.bonds) ending on that atom of m; whether a carbon is terminal. */
export function externalBondCounts(doc: Doc, m: Molecule): Map<string, number> {
  const ids = new Set(m.atoms.map((a) => a.id));
  const out = new Map<string, number>();
  for (const b of doc.bonds) {
    for (const end of [b.from, b.to]) {
      if (ids.has(end.node)) out.set(end.node, (out.get(end.node) ?? 0) + 1);
    }
  }
  return out;
}

/**
 * Fraction of p->q an atom end gives up so the line stops at the edge of its label's box (0 for shapes and bare
 * atoms). The label comes from the same code moleculeDrawing uses, so canvas, export and hit-testing agree.
 */
function atomGapT(doc: Doc, r: ResolvedEnd, p: Vec, q: Vec): number {
  if (r.kind !== 'atom') return 0;
  const label = moleculeAtomLabel(r.molecule, r.atom.id, doc.source?.version ?? 2000, externalBondOrders(doc, r.molecule), queryDrawing(doc.molecules), externalBondCounts(doc, r.molecule));
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (!label || len === 0) return 0;
  return labelPull(labelPullback(label, [(q[0] - p[0]) / len, (q[1] - p[1]) / len]), len, false) / len;
}

export function visibleSegment(doc: Doc, bond: Bond): [Vec, Vec] | null {
  const from = resolveEnd(doc, bond.from);
  const to = resolveEnd(doc, bond.to);
  if (!from || !to) return null;
  const p = worldOf(from, bond.from);
  const q = worldOf(to, bond.to);
  // A shape hides part of the line; an atom side ends at the atom, or at the label box of a labelled one.
  const ta = from.kind === 'shape' ? exitT(nodeRect(from.node), p, q) : atomGapT(doc, from, p, q);
  const tb = to.kind === 'shape' ? exitT(nodeRect(to.node), q, p) : atomGapT(doc, to, q, p);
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

/** World position of a resize handle: corners and edge midpoints of the shape box, or of its visible part (insets). */
export function handlePoint(n: TemplateNode, h: Handle, insets?: Insets): Vec {
  const { sx, sy } = handleDir(h);
  const r = contentRect(n, insets);
  return [r.x + (sx * r.w) / 2, r.y + (sy * r.h) / 2];
}

/** The handle within `tol` (world units) of p; corners win over edge midpoints on tiny shapes. */
export function hitHandle(n: TemplateNode, p: Vec, tol: number, insets?: Insets): Handle | null {
  for (const h of HANDLES) {
    const q = handlePoint(n, h, insets);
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
  const from = resolveEnd(doc, bond.from);
  const to = resolveEnd(doc, bond.to);
  if (!from || !to) return null;
  const p = worldOf(from, bond.from);
  const q = worldOf(to, bond.to);
  if (DECORATED.has(bond.type)) return visibleSegment(doc, bond) ?? [p, q];
  // A labelled atom end stops short of its label; shape ends stay at the anchor.
  const ta = atomGapT(doc, from, p, q);
  const tb = atomGapT(doc, to, q, p);
  if (ta === 0 && tb === 0) return [p, q];
  const at = (t: number): Vec => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  return [at(ta), at(1 - tb)];
}

/** Nearest atom within max(tol, 0.25) world units of p; on a tie the first atom wins. */
export function hitAtom(doc: Doc, p: Vec, tol: number): string | null {
  const reach = Math.max(tol, 0.25);
  let best: string | null = null;
  let bestD = Infinity;
  for (const m of doc.molecules ?? []) {
    for (const a of m.atoms) {
      const d = Math.hypot(p[0] - a.x, p[1] - a.y);
      if (d <= reach && d < bestD) { best = a.id; bestD = d; }
    }
  }
  return best;
}

/** The molecule under p: one of its atoms is hit, or p is within tol of one of its atom–atom bonds. */
export function hitMolecule(doc: Doc, p: Vec, tol: number): string | null {
  const molecules = doc.molecules ?? [];
  const atom = hitAtom(doc, p, tol);
  if (atom) return molecules.find((m) => m.atoms.some((a) => a.id === atom))!.id;
  for (let i = molecules.length - 1; i >= 0; i--) {
    const m = molecules[i];
    const at = new Map(m.atoms.map((a) => [a.id, [a.x, a.y] as Vec]));
    for (const b of m.bonds) {
      const pa = at.get(b.a);
      const pb = at.get(b.b);
      if (pa && pb && distToSegment(p, pa, pb) <= tol) return m.id;
    }
  }
  return null;
}

/** Molecules whose atoms all lie in the rectangle spanned by corners a and b (any order). */
export function moleculesInRect(doc: Doc, a: Vec, b: Vec): string[] {
  const r: Rect = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
  return (doc.molecules ?? [])
    .filter((m) => m.atoms.length > 0 && m.atoms.every((at) => inRect(r, [at.x, at.y])))
    .map((m) => m.id);
}

function boundsOf(doc: Doc, atomPad: number): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (r: Rect) => { x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1); };
  for (const n of doc.templates) add(nodeRect(n));
  for (const m of doc.molecules ?? []) for (const a of m.atoms) add({ x0: a.x - atomPad, y0: a.y - atomPad, x1: a.x + atomPad, y1: a.y + atomPad });
  return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

/** Box around the shape boxes and atom points of a doc; null when it has neither. */
export function docBounds(doc: Doc): Rect | null {
  return boundsOf(doc, 0);
}

/**
 * The box the viewport fits: like docBounds, but each atom counts as a 1x1 box (0.5 per side) so a lone atom
 * or a straight row of atoms never has zero extent. Shape-only docs give exactly docBounds.
 */
export function fitBounds(doc: Doc): Rect | null {
  return boundsOf(doc, 0.5);
}
