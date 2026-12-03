import { describe, expect, it } from 'vitest';
import { cursorFor, hoverTarget, pointerDown, pointerMove, pointerUp } from '../../src/canvas/gestures';
import type { Ctx } from '../../src/canvas/gestures';
import type { Doc, Selection } from '../../src/model/types';
import { EMPTY_SELECTION } from '../../src/model/types';
import type { Tool } from '../../src/ui/editorState';

const doc: Doc = {
  templates: [
    { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 2 },
    { id: 'b', templateId: 1, x: 2, y: -2, w: 2, h: 2 }, // its nw handle sits exactly on a's se handle
    { id: 'c', templateId: 1, x: 10, y: 0, w: 2, h: 2 },
  ],
  bonds: [], labels: [],
};
const ctx = (selection: Selection = EMPTY_SELECTION, tool: Tool = { kind: 'select' }, d: Doc = doc): Ctx =>
  ({ doc: d, tool, selection, labelSizes: new Map(), hitTol: 0.15 });
const none = { shift: false };

describe('hover handles', () => {
  it('with nothing selected, a handle of the hovered shape is a hover target', () => {
    expect(hoverTarget(ctx(), [10.9, -0.9])).toEqual({ kind: 'handle', id: 'c', handle: 'se' });
  });
  it('the zone just outside the bounds keeps the handle reachable', () => {
    expect(hoverTarget(ctx(), [11.08, -1.08])).toEqual({ kind: 'handle', id: 'c', handle: 'se' });
    expect(hoverTarget(ctx(), [11.4, -1.4])).toBeNull();
  });
  it('a hovered shape\'s handle zone is 4 px (0.1 world at hitTol 0.15); a selected shape keeps 6 px', () => {
    expect(hoverTarget(ctx(), [11.12, -1.12])).toBeNull();
    expect(hoverTarget(ctx({ nodes: ['c'], bonds: [], labels: [], molecules: [] }), [11.12, -1.12])).toEqual({ kind: 'handle', id: 'c', handle: 'se' });
  });
  it('inside the shape away from handles is a plain node hover', () => {
    expect(hoverTarget(ctx(), [10, 0])).toEqual({ kind: 'node', id: 'c' });
  });
  it('only the hovered shape contributes handles (overlap goes to the topmost shape under the pointer)', () => {
    // both a's se and b's nw handles are here; b is on top, so it is the hovered shape
    expect(hoverTarget(ctx(), [1.0, -1.0])).toEqual({ kind: 'handle', id: 'b', handle: 'nw' });
    // inside a only (b starts at x=1): a's own handle
    expect(hoverTarget(ctx(), [0.9, -0.9])).toEqual({ kind: 'handle', id: 'a', handle: 'se' });
  });
  it('a selected shape wins over a hovered one when both handles are under the pointer', () => {
    const t = hoverTarget(ctx({ nodes: ['a'], bonds: [], labels: [], molecules: [] }), [1.0, -1.0]);
    expect(t).toEqual({ kind: 'handle', id: 'a', handle: 'se' });
    const t2 = hoverTarget(ctx({ nodes: ['b'], bonds: [], labels: [], molecules: [] }), [1.0, -1.0]);
    expect(t2).toEqual({ kind: 'handle', id: 'b', handle: 'nw' });
  });
  it('pressing it starts a resize of that shape and selects it alone', () => {
    const down = pointerDown(ctx(), [10.9, -0.9], none);
    expect(down.gesture).toMatchObject({ kind: 'resize', id: 'c', handle: 'se' });
    expect(down.selection).toEqual({ nodes: ['c'], bonds: [], labels: [], molecules: [] });
    const g = pointerMove(ctx(), down.gesture, [11.9, -1.9]).gesture;
    const up = pointerUp(ctx(), g, [11.9, -1.9], none);
    expect(up.action).toMatchObject({ type: 'resizeNode', id: 'c', w: 3, h: 3 });
  });
  it('in a multi-selection only the hovered shape resizes, and the group stays selected', () => {
    const c = ctx({ nodes: ['a', 'c'], bonds: [], labels: [], molecules: [] });
    const down = pointerDown(c, [10.9, -0.9], none);
    expect(down.gesture).toMatchObject({ kind: 'resize', id: 'c' });
    expect(down.selection).toBeUndefined();
    const up = pointerUp(c, pointerMove(c, down.gesture, [11.9, -1.9]).gesture, [11.9, -1.9], none);
    expect(up.action).toMatchObject({ type: 'resizeNode', id: 'c' });
    expect(up.selection).toBeUndefined();
  });
  it('a hovered handle of a shape outside the multi-selection selects that shape alone', () => {
    const down = pointerDown(ctx({ nodes: ['a', 'b'], bonds: [], labels: [], molecules: [] }), [10.9, -0.9], none);
    expect(down.selection).toEqual({ nodes: ['c'], bonds: [], labels: [], molecules: [] });
  });
  it('an already single-selected shape keeps its selection untouched', () => {
    expect(pointerDown(ctx({ nodes: ['c'], bonds: [], labels: [], molecules: [] }), [10.9, -0.9], none).selection).toBeUndefined();
  });
  it('resize cursors on hovered handles', () => {
    expect(cursorFor({ kind: 'select' }, hoverTarget(ctx(), [10.9, -0.9]))).toBe('nwse-resize');
  });
  it('not in the Bond or Text tools', () => {
    expect(hoverTarget(ctx(EMPTY_SELECTION, { kind: 'bond', bondType: 'single' }), [10.9, -0.9])?.kind).toBe('node');
    expect(hoverTarget(ctx(EMPTY_SELECTION, { kind: 'text' }), [10.9, -0.9])?.kind).toBe('node');
    expect(hoverTarget(ctx(EMPTY_SELECTION, { kind: 'text' }), [11.1, -1.1])).toBeNull();
  });
});

describe('hovered handles yield to labels and bonds', () => {
  // c's e (edge-midpoint) handle is at (11, 0); a bond leaves c there towards d; c's label starts just right of it.
  const d2: Doc = {
    templates: [
      { id: 'c', templateId: 1, x: 10, y: 0, w: 2, h: 2 },
      { id: 'd', templateId: 1, x: 16, y: 0, w: 2, h: 2 },
    ],
    bonds: [{ id: 'k', type: 'single', from: { node: 'c', anchor: [1, 0] }, to: { node: 'd', anchor: [-1, 0] } }],
    labels: [{ id: 'l', node: 'c', offset: [1.05, -1.2], runs: [{ text: 'Pt' }] }],
  };
  const c2 = (selection: Selection = EMPTY_SELECTION): Ctx =>
    ({ doc: d2, tool: { kind: 'select' }, selection, labelSizes: new Map([['l', { w: 1, h: 0.5 }]]), hitTol: 0.15 });

  it('pressing a bond end next to a hovered shape\'s edge-midpoint handle selects the bond, not a resize', () => {
    const down = pointerDown(c2(), [11.05, 0], none);
    expect(down.gesture.kind).not.toBe('resize');
    expect(down.selection).toEqual({ nodes: [], bonds: ['k'], labels: [], molecules: [] });
    expect(hoverTarget(c2(), [11.05, 0])).toEqual({ kind: 'bond', id: 'k' });
  });
  it('a label over a hovered shape\'s handle wins', () => {
    // c's se handle is at (11, -1); the label box spans x 11.05..12.05, y -1.45..-0.95
    const p: [number, number] = [11.07, -1.0];
    expect(hoverTarget(c2(), p)).toEqual({ kind: 'label', id: 'l' });
    expect(pointerDown(c2(), p, none).gesture).toMatchObject({ kind: 'dragLabel', id: 'l' });
  });
  it('the selected shape\'s handles still take top priority over a bond', () => {
    const s = { nodes: ['c'], bonds: [], labels: [], molecules: [] };
    expect(pointerDown(c2(s), [11.05, 0], none).gesture).toMatchObject({ kind: 'resize', id: 'c', handle: 'e' });
  });
  it('away from handles, the old press priority is unchanged (shape over bond)', () => {
    expect(pointerDown(c2(), [10.5, 0], none).gesture).toMatchObject({ kind: 'dragNodes', ids: ['c'] });
  });
});
