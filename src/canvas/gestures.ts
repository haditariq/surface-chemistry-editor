import { handlePoint, hitBond, hitHandle, hitLabel, hitNode, nodesInRect, worldToAnchor } from '../geometry/geometry';
import { newId } from '../model/ids';
import type { Action } from '../model/reducer';
import { reduce } from '../model/reducer';
import { resizeFromHandle } from '../model/resize';
import type { Handle } from '../model/resize';
import type { Tool } from '../ui/editorState';
import type { BondEnd, Doc, Selection, TemplateNode, Vec } from '../model/types';
import { EMPTY_SELECTION } from '../model/types';

export type Gesture =
  | { kind: 'idle' }
  | { kind: 'dragNodes'; ids: string[]; start: Vec; last: Vec }
  | { kind: 'dragLabel'; id: string; start: Vec; last: Vec }
  /** `add`: Shift was held at press, so the result is added to the existing selection. */
  | { kind: 'rubber'; a: Vec; b: Vec; add: boolean }
  | { kind: 'bond'; from: BondEnd; start: Vec; cursor: Vec }
  | { kind: 'bondClick'; id: string; start: Vec }
  /** `orig` is the shape as it was when the handle was pressed; every move is computed from it. */
  | { kind: 'resize'; id: string; handle: Handle; orig: TemplateNode; start: Vec; grab: Vec };

export type Hover =
  | { kind: 'node' | 'bond' | 'label'; id: string }
  | { kind: 'handle'; id: string; handle: Handle };

export interface Mods { shift: boolean }

export interface Ctx {
  doc: Doc;
  tool: Tool;
  selection: Selection;
  labelSizes: Map<string, { w: number; h: number }>;
  /** bond hit tolerance in world units (6 px / scale) */
  hitTol: number;
}

export const IDLE: Gesture = { kind: 'idle' };

/** Movement under 3 screen px counts as a click (hitTol is 6 px in world units). */
const deadZone = (ctx: Ctx) => ctx.hitTol / 2;
const moved = (ctx: Ctx, a: Vec, b: Vec) => Math.hypot(b[0] - a[0], b[1] - a[1]) >= deadZone(ctx);

const sel = (s: Partial<Selection>): Selection => ({ ...EMPTY_SELECTION, ...s });

/** Press priority: label > shape > bond > empty (labels are drawn on top). */
export function pointerDown(ctx: Ctx, p: Vec, mods: Mods): { gesture: Gesture; selection?: Selection } {
  if (ctx.tool.kind === 'bond') return bondDown(ctx, p);
  // Free-floating text is not supported (a label is a shape's TextNode), so a press only routes to the editor via textTarget.
  if (ctx.tool.kind === 'text') return { gesture: IDLE };

  // The selected shape's handles sit above everything; a hovered shape's handles yield to labels and bonds.
  const handle = handleAt(ctx, p);
  if (handle) {
    const orig = ctx.doc.templates.find((t) => t.id === handle.id)!;
    // Offset from the press point to the handle centre, so the shape does not jump when the drag starts.
    const q = handlePoint(orig, handle.handle);
    // Resizing a shape that is already selected (alone or in a group) keeps the selection; resizing an
    // unselected hovered shape selects it alone, so its handles persist through and after the drag.
    const keep = ctx.selection.nodes.includes(orig.id);
    return {
      gesture: { kind: 'resize', id: orig.id, handle: handle.handle, orig, start: p, grab: [q[0] - p[0], q[1] - p[1]] },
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
      : mods.shift ? sel({ nodes: [...ctx.selection.nodes, node] }) : sel({ nodes: [node] });
    const ids = (selection ?? ctx.selection).nodes;
    return { gesture: { kind: 'dragNodes', ids, start: p, last: p }, selection };
  }

  const bond = hitBond(ctx.doc, p, ctx.hitTol);
  if (bond) return { gesture: IDLE, selection: sel({ bonds: [bond] }) };

  return { gesture: { kind: 'rubber', a: p, b: p, add: mods.shift } };
}

function selectedHandle(ctx: Ctx, p: Vec): { id: string; handle: Handle } | null {
  if (ctx.tool.kind !== 'select' || ctx.selection.nodes.length !== 1) return null;
  const node = ctx.doc.templates.find((t) => t.id === ctx.selection.nodes[0]);
  const handle = node ? hitHandle(node, p, ctx.hitTol) : null;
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
    const handle = hitHandle(node, p, hoverHandleTol(ctx));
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
  const zoneBond = hoveredHandle(ctx, p) ? hitBond(ctx.doc, p, ctx.hitTol) : null;
  if (zoneBond) return { kind: 'bond', id: zoneBond };
  const node = hitNode(ctx.doc, p);
  if (node) return { kind: 'node', id: node };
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
  if (tool.kind === 'bond') return hover.kind === 'label' ? 'default' : 'crosshair';
  return 'move';
}

/** Bond tool: press on a shape starts a bond, press on a bond clicks it, empty does nothing. */
function bondDown(ctx: Ctx, p: Vec): { gesture: Gesture } {
  const nodeId = hitNode(ctx.doc, p);
  const node = nodeId ? ctx.doc.templates.find((t) => t.id === nodeId) : undefined;
  if (node) return { gesture: { kind: 'bond', from: { node: node.id, anchor: worldToAnchor(node, p) }, start: p, cursor: p } };
  const bond = hitBond(ctx.doc, p, ctx.hitTol);
  if (bond) return { gesture: { kind: 'bondClick', id: bond, start: p } };
  return { gesture: IDLE };
}

function dragAction(ctx: Ctx, g: Gesture, p: Vec, mods: Mods = { shift: false }): Action | undefined {
  if (g.kind === 'resize') {
    if (!moved(ctx, g.start, p)) return undefined;
    const box = resizeFromHandle(g.orig, g.handle, [p[0] + g.grab[0], p[1] + g.grab[1]], mods.shift);
    return { type: 'resizeNode', id: g.id, ...box };
  }
  if (g.kind !== 'dragNodes' && g.kind !== 'dragLabel') return undefined;
  const delta: Vec = [p[0] - g.start[0], p[1] - g.start[1]];
  if (!moved(ctx, g.start, p)) return undefined;
  return g.kind === 'dragNodes' ? { type: 'moveNodes', ids: g.ids, delta } : { type: 'moveLabel', id: g.id, delta };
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
      // Shift adds to the selection that was there; a plain band replaces it.
      const nodes = g.add ? [...ctx.selection.nodes, ...found.filter((n) => !ctx.selection.nodes.includes(n))] : found;
      return { selection: g.add ? { ...ctx.selection, nodes } : sel({ nodes }) };
    }
    case 'bondClick': {
      if (ctx.tool.kind !== 'bond' || moved(ctx, g.start, p)) return {};
      return { action: { type: 'clickBond', id: g.id, tool: ctx.tool.bondType } };
    }
    case 'bond': {
      if (ctx.tool.kind !== 'bond' || !moved(ctx, g.start, p)) return {};
      const nodeId = hitNode(ctx.doc, p);
      const node = nodeId ? ctx.doc.templates.find((t) => t.id === nodeId) : undefined;
      if (!node || node.id === g.from.node) return {};
      return { action: { type: 'connect', id: newId('b'), from: g.from, to: { node: node.id, anchor: worldToAnchor(node, p) }, bondType: ctx.tool.bondType } };
    }
    default: return {};
  }
}
