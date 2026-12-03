import { handlePoint, hitAtom, hitBond, hitHandle, hitLabel, hitMolecule, hitNode, moleculesInRect, nodesInRect, worldToAnchor } from '../geometry/geometry';
import { isLockedR } from '../model/elements';
import { newId } from '../model/ids';
import type { Action } from '../model/reducer';
import { reduce } from '../model/reducer';
import { resizeFromHandle } from '../model/resize';
import type { Handle } from '../model/resize';
import type { Insets } from '../geometry/contentBox';
import type { Tool } from '../ui/editorState';
import type { BondEnd, Doc, Selection, TemplateNode, Vec } from '../model/types';
import { EMPTY_SELECTION } from '../model/types';

export type Gesture =
  | { kind: 'idle' }
  /** `molecules`: the molecules that move with the shapes (each as one rigid piece). */
  | { kind: 'dragNodes'; ids: string[]; molecules: string[]; start: Vec; last: Vec }
  | { kind: 'dragLabel'; id: string; start: Vec; last: Vec }
  /** `add`: Shift was held at press, so the result is added to the existing selection. */
  | { kind: 'rubber'; a: Vec; b: Vec; add: boolean }
  | { kind: 'bond'; from: BondEnd; start: Vec; cursor: Vec }
  | { kind: 'bondClick'; id: string; start: Vec }
  /** `orig` is the shape as it was when the handle was pressed; every move is computed from it. */
  | { kind: 'resize'; id: string; handle: Handle; orig: TemplateNode; insets?: Insets; start: Vec; grab: Vec };

export type Hover =
  | { kind: 'node' | 'bond' | 'label'; id: string }
  | { kind: 'handle'; id: string; handle: Handle }
  /** An atom is a target of the bond tool only; with the select tool the whole molecule is. */
  | { kind: 'atom'; id: string }
  | { kind: 'molecule'; id: string };

export interface Mods { shift: boolean }

export interface Ctx {
  doc: Doc;
  tool: Tool;
  selection: Selection;
  labelSizes: Map<string, { w: number; h: number }>;
  /** bond hit tolerance in world units (6 px / scale) */
  hitTol: number;
  /** Transparent margins of a shape's picture; the resize handles sit on its visible part. */
  insetsOf?: (n: TemplateNode) => Insets | undefined;
}

export const IDLE: Gesture = { kind: 'idle' };

/** Movement under 3 screen px counts as a click (hitTol is 6 px in world units). */
const deadZone = (ctx: Ctx) => ctx.hitTol / 2;
const moved = (ctx: Ctx, a: Vec, b: Vec) => Math.hypot(b[0] - a[0], b[1] - a[1]) >= deadZone(ctx);

const sel = (s: Partial<Selection>): Selection => ({ ...EMPTY_SELECTION, ...s });

/** Press priority: label > shape > molecule > bond > empty (labels are drawn on top, molecules under shapes). */
export function pointerDown(ctx: Ctx, p: Vec, mods: Mods): { gesture: Gesture; selection?: Selection } {
  if (ctx.tool.kind === 'bond') return bondDown(ctx, p);
  // Free-floating text is not supported (a label is a shape's TextNode), so a press only routes to the editor via textTarget.
  if (ctx.tool.kind === 'text') return { gesture: IDLE };

  // The selected shape's handles sit above everything; a hovered shape's handles yield to labels and bonds.
  const handle = handleAt(ctx, p);
  if (handle) {
    const orig = ctx.doc.templates.find((t) => t.id === handle.id)!;
    // Offset from the press point to the handle centre, so the shape does not jump when the drag starts.
    // The margins are fixed for the whole drag: the cache is keyed by aspect, which a free resize changes.
    const insets = ctx.insetsOf?.(orig);
    const q = handlePoint(orig, handle.handle, insets);
    // Resizing a shape that is already selected (alone or in a group) keeps the selection; resizing an
    // unselected hovered shape selects it alone, so its handles persist through and after the drag.
    const keep = ctx.selection.nodes.includes(orig.id);
    return {
      gesture: { kind: 'resize', id: orig.id, handle: handle.handle, orig, insets, start: p, grab: [q[0] - p[0], q[1] - p[1]] },
      selection: keep ? undefined : sel({ nodes: [orig.id] }),
    };
  }

  const label = hitLabel(ctx.doc, p, ctx.labelSizes);
  if (label) return { gesture: { kind: 'dragLabel', id: label, start: p, last: p }, selection: sel({ labels: [label] }) };

  // In a hovered shape's handle zone a bond outranks the shape, so a bond end next to a handle stays pickable.
  const zoneBond = hoveredHandle(ctx, p) ? hitBond(ctx.doc, p, ctx.hitTol) : null;
  if (zoneBond) return { gesture: IDLE, selection: sel({ bonds: [zoneBond] }) };

  const node = hitNode(ctx.doc, p);
  if (node) {
    const already = ctx.selection.nodes.includes(node);
    // Shift-click on a selected shape removes it from the selection (and starts no drag).
    if (mods.shift && already) {
      return { gesture: IDLE, selection: { ...ctx.selection, nodes: ctx.selection.nodes.filter((n) => n !== node) } };
    }
    // Pressing an already-selected shape keeps the selection so the whole group drags.
    const selection = already ? undefined
      : mods.shift ? sel({ nodes: [...ctx.selection.nodes, node], molecules: ctx.selection.molecules }) : sel({ nodes: [node] });
    return { gesture: dragOf(selection ?? ctx.selection, p), selection };
  }

  const molecule = hitMolecule(ctx.doc, p, ctx.hitTol);
  if (molecule) {
    const already = ctx.selection.molecules.includes(molecule);
    if (mods.shift && already) {
      return { gesture: IDLE, selection: { ...ctx.selection, molecules: ctx.selection.molecules.filter((m) => m !== molecule) } };
    }
    const selection = already ? undefined
      : mods.shift ? sel({ nodes: ctx.selection.nodes, molecules: [...ctx.selection.molecules, molecule] }) : sel({ molecules: [molecule] });
    return { gesture: dragOf(selection ?? ctx.selection, p), selection };
  }

  const bond = hitBond(ctx.doc, p, ctx.hitTol);
  if (bond) return { gesture: IDLE, selection: sel({ bonds: [bond] }) };

  return { gesture: { kind: 'rubber', a: p, b: p, add: mods.shift } };
}

/** A drag of the selected shapes and molecules, starting at p. */
const dragOf = (s: Selection, p: Vec): Gesture => ({ kind: 'dragNodes', ids: s.nodes, molecules: s.molecules, start: p, last: p });

function selectedHandle(ctx: Ctx, p: Vec): { id: string; handle: Handle } | null {
  if (ctx.tool.kind !== 'select' || ctx.selection.nodes.length !== 1) return null;
  const node = ctx.doc.templates.find((t) => t.id === ctx.selection.nodes[0]);
  const handle = node ? hitHandle(node, p, ctx.hitTol, ctx.insetsOf?.(node)) : null;
  return node && handle ? { id: node.id, handle } : null;
}

/** A hovered (not selected) shape's handle zone is 4 px, two thirds of the selected shape's 6 px (hitTol). */
const hoverHandleTol = (ctx: Ctx) => (ctx.hitTol * 2) / 3;

/**
 * Handles of the hovered shape: the shape under the pointer, or, when the pointer is just outside every shape,
 * any shape whose handle zone it is in. That keeps the handles reachable.
 */
function hoveredHandle(ctx: Ctx, p: Vec): { id: string; handle: Handle } | null {
  if (ctx.tool.kind !== 'select') return null;
  const under = hitNode(ctx.doc, p);
  const candidates = under ? ctx.doc.templates.filter((t) => t.id === under) : [...ctx.doc.templates].reverse();
  for (const node of candidates) {
    const handle = hitHandle(node, p, hoverHandleTol(ctx), ctx.insetsOf?.(node));
    if (handle) return { id: node.id, handle };
  }
  return null;
}

/**
 * Priority: the selected single shape's handles, then labels and bonds, then a hovered shape's handles.
 * Returns the handle only when it wins at p.
 */
export function handleAt(ctx: Ctx, p: Vec): { id: string; handle: Handle } | null {
  const selected = selectedHandle(ctx, p);
  if (selected) return selected;
  if (hitLabel(ctx.doc, p, ctx.labelSizes) || hitBond(ctx.doc, p, ctx.hitTol)) return null;
  return hoveredHandle(ctx, p);
}

/** Text tool: the shape whose label a click at p should edit (a label routes to its shape); null otherwise. */
export function textTarget(ctx: Ctx, p: Vec): string | null {
  const labelId = hitLabel(ctx.doc, p, ctx.labelSizes);
  const label = labelId ? ctx.doc.labels.find((l) => l.id === labelId) : undefined;
  if (label) return label.node;
  return hitNode(ctx.doc, p);
}

/**
 * Text tool click: like textTarget, but a click whose pointer moved past the dead zone since pointerdown
 * (a drag, not a click) is ignored: undefined, so the caller neither edits nor shows the "missed" hint.
 * `down` is the press point, or null when none was recorded.
 */
export function textClickTarget(ctx: Ctx, down: Vec | null, up: Vec): string | null | undefined {
  if (down && moved(ctx, down, up)) return undefined;
  return textTarget(ctx, up);
}

/** What is under the cursor, for hover styling and the cursor shape (same priority as a press). */
export function hoverTarget(ctx: Ctx, p: Vec): Hover | null {
  const handle = handleAt(ctx, p);
  if (handle) return { kind: 'handle', ...handle };
  const label = hitLabel(ctx.doc, p, ctx.labelSizes);
  if (label) return { kind: 'label', id: label };
  const atom = ctx.tool.kind === 'bond' ? bondableAtom(ctx, p) : null;
  if (atom) return { kind: 'atom', id: atom };
  const zoneBond = hoveredHandle(ctx, p) ? hitBond(ctx.doc, p, ctx.hitTol) : null;
  if (zoneBond) return { kind: 'bond', id: zoneBond };
  const node = hitNode(ctx.doc, p);
  if (node) return { kind: 'node', id: node };
  // Molecule atom–atom bonds hover as the molecule, never as a bond. The Text tool ignores molecules.
  const molecule = ctx.tool.kind === 'text' ? null : hitMolecule(ctx.doc, p, ctx.hitTol);
  if (molecule) return { kind: 'molecule', id: molecule };
  // Text tool edits labels only: bonds are not targets.
  const bond = ctx.tool.kind === 'text' ? null : hitBond(ctx.doc, p, ctx.hitTol);
  if (bond) return { kind: 'bond', id: bond };
  return null;
}

const RESIZE_CURSOR: Record<Handle, string> = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
};

export function cursorFor(tool: Tool, hover: Hover | null): string {
  if (!hover) return 'default';
  if (hover.kind === 'handle') return RESIZE_CURSOR[hover.handle];
  if (hover.kind === 'bond') return 'pointer';
  if (tool.kind === 'text') return 'text';
  // A molecule's own bonds are locked, so only its atoms are bond-tool targets.
  if (tool.kind === 'bond') return hover.kind === 'label' || hover.kind === 'molecule' ? 'default' : 'crosshair';
  return 'move';
}

/** The atom under p that a shape can be bonded to: the nearest one, unless that is a locked R# atom. */
function bondableAtom(ctx: Ctx, p: Vec): string | null {
  const atom = hitAtom(ctx.doc, p, ctx.hitTol);
  return atom && !isLockedR(ctx.doc, atom) ? atom : null;
}

/** The bond-tool end at p: an atom (anchor [0, 0]) outranks a shape; null over anything else. */
function bondEndAt(ctx: Ctx, p: Vec): BondEnd | null {
  const atom = bondableAtom(ctx, p);
  if (atom) return { node: atom, anchor: [0, 0] };
  const nodeId = hitNode(ctx.doc, p);
  const node = nodeId ? ctx.doc.templates.find((t) => t.id === nodeId) : undefined;
  return node ? { node: node.id, anchor: worldToAnchor(node, p) } : null;
}

/** True when id is an atom of one of the doc's molecules. */
export const isAtomId = (doc: Doc, id: string) => (doc.molecules ?? []).some((m) => m.atoms.some((a) => a.id === id));

/**
 * Bond tool: press on an atom or a shape starts a bond, press on a (shape) bond clicks it, anything else
 * (empty canvas, a molecule's own bonds) does nothing.
 */
function bondDown(ctx: Ctx, p: Vec): { gesture: Gesture } {
  const from = bondEndAt(ctx, p);
  if (from) return { gesture: { kind: 'bond', from, start: p, cursor: p } };
  if (hitMolecule(ctx.doc, p, ctx.hitTol)) return { gesture: IDLE };
  const bond = hitBond(ctx.doc, p, ctx.hitTol);
  if (bond) return { gesture: { kind: 'bondClick', id: bond, start: p } };
  return { gesture: IDLE };
}

function dragAction(ctx: Ctx, g: Gesture, p: Vec, mods: Mods = { shift: false }): Action | undefined {
  if (g.kind === 'resize') {
    if (!moved(ctx, g.start, p)) return undefined;
    const box = resizeFromHandle(g.orig, g.handle, [p[0] + g.grab[0], p[1] + g.grab[1]], mods.shift, g.insets);
    return { type: 'resizeNode', id: g.id, ...box };
  }
  if (g.kind !== 'dragNodes' && g.kind !== 'dragLabel') return undefined;
  const delta: Vec = [p[0] - g.start[0], p[1] - g.start[1]];
  if (!moved(ctx, g.start, p)) return undefined;
  if (g.kind === 'dragLabel') return { type: 'moveLabel', id: g.id, delta };
  return { type: 'moveNodes', ids: g.ids, ...(g.molecules.length > 0 && { molecules: g.molecules }), delta };
}

export function pointerMove(ctx: Ctx, g: Gesture, p: Vec, mods: Mods = { shift: false }): { gesture: Gesture; preview?: Doc } {
  switch (g.kind) {
    case 'dragNodes':
    case 'dragLabel':
    case 'resize': {
      const action = dragAction(ctx, g, p, mods);
      return { gesture: g.kind === 'resize' ? g : { ...g, last: p }, preview: action ? reduce(ctx.doc, action) : ctx.doc };
    }
    case 'rubber': return { gesture: { ...g, b: p } };
    case 'bond': return { gesture: { ...g, cursor: p } };
    default: return { gesture: g };
  }
}

export function pointerUp(ctx: Ctx, g: Gesture, p: Vec, mods: Mods = { shift: false }): { action?: Action; selection?: Selection } {
  switch (g.kind) {
    case 'dragNodes':
    case 'dragLabel':
    case 'resize': {
      const action = dragAction(ctx, g, p, mods);
      return action ? { action } : {};
    }
    case 'rubber': {
      const found = nodesInRect(ctx.doc, g.a, p);
      const foundMols = moleculesInRect(ctx.doc, g.a, p);
      // Shift adds to the selection that was there; a plain band replaces it.
      if (!g.add) return { selection: sel({ nodes: found, molecules: foundMols }) };
      const union = (had: string[], add: string[]) => [...had, ...add.filter((x) => !had.includes(x))];
      return { selection: { ...ctx.selection, nodes: union(ctx.selection.nodes, found), molecules: union(ctx.selection.molecules, foundMols) } };
    }
    case 'bondClick': {
      if (ctx.tool.kind !== 'bond' || moved(ctx, g.start, p)) return {};
      return { action: { type: 'clickBond', id: g.id, tool: ctx.tool.bondType } };
    }
    case 'bond': {
      if (ctx.tool.kind !== 'bond' || !moved(ctx, g.start, p)) return {};
      const to = bondEndAt(ctx, p);
      // Same end, or atom to atom (that would change the molecule's chemistry): no bond.
      if (!to || to.node === g.from.node || (isAtomId(ctx.doc, to.node) && isAtomId(ctx.doc, g.from.node))) return {};
      return { action: { type: 'connect', id: newId('b'), from: g.from, to, bondType: ctx.tool.bondType } };
    }
    default: return {};
  }
}
