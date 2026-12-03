import { describe, expect, it } from 'vitest';
import { cursorFor, hoverTarget, pointerDown, pointerMove, pointerUp } from '../../src/canvas/gestures';
import type { Ctx } from '../../src/canvas/gestures';
import { handlePoint, hitHandle } from '../../src/geometry/geometry';
import { reduce } from '../../src/model/reducer';
import type { Doc, Selection } from '../../src/model/types';
import { EMPTY_SELECTION } from '../../src/model/types';

const doc: Doc = {
  templates: [
    { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 1 },
    { id: 'b', templateId: 1, x: 6, y: 0, w: 2, h: 1 },
  ],
  bonds: [{ id: 'k', type: 'single', from: { node: 'a', anchor: [1, 0] }, to: { node: 'b', anchor: [-1, 0] } }],
  labels: [{ id: 'l', node: 'a', offset: [1.25, 0.8], runs: [{ text: 'Pt' }] }],
};
const only = (id: string): Selection => ({ ...EMPTY_SELECTION, nodes: [id] });
const ctx = (selection: Selection = EMPTY_SELECTION, tool: Ctx['tool'] = { kind: 'select' }): Ctx => ({
  doc, tool, selection, labelSizes: new Map([['l', { w: 1, h: 0.5 }]]), hitTol: 0.15,
});

describe('handles', () => {
  it('handlePoint gives corners and edge midpoints (y up)', () => {
    const n = doc.templates[0];
    expect(handlePoint(n, 'se')).toEqual([1, -0.5]);
    expect(handlePoint(n, 'n')).toEqual([0, 0.5]);
    expect(handlePoint(n, 'w')).toEqual([-1, 0]);
  });
  it('hitHandle finds a handle within tolerance, corners first', () => {
    expect(hitHandle(doc.templates[0], [1.05, -0.45], 0.15)).toBe('se');
    expect(hitHandle(doc.templates[0], [0, 0], 0.15)).toBeNull();
  });
});

describe('resize gesture', () => {
  it('pressing a handle of the single selected shape starts a resize without changing selection', () => {
    const down = pointerDown(ctx(only('a')), [1, -0.5], { shift: false });
    expect(down.gesture.kind).toBe('resize');
    expect(down.selection).toBeUndefined();
  });
  it('handles take priority over a label that overlaps them', () => {
    // label at offset (1.25,0.8) -> spans x 1.25..2.25, y 0.55..1.05 ; ne handle is at (1, 0.5)
    const down = pointerDown(ctx(only('a')), [1, 0.5], { shift: false });
    expect(down.gesture.kind).toBe('resize');
  });
  it('several selected shapes have no handles of their own (the hovered shape resizes alone, the group stays selected), nor does the bond tool', () => {
    const two: Selection = { ...EMPTY_SELECTION, nodes: ['a', 'b'] };
    const d = pointerDown(ctx(two), [1, -0.5], { shift: false });
    expect(d.gesture).toMatchObject({ kind: 'resize', id: 'a' });
    expect(d.selection).toBeUndefined();
    expect(pointerDown(ctx(two), [0, 0.2], { shift: false }).gesture.kind).toBe('dragNodes');
    expect(pointerDown(ctx(only('a'), { kind: 'bond', bondType: 'single' }), [1, -0.5], { shift: false }).gesture.kind).toBe('bond');
  });
  it('drag previews live, commits one resizeNode on release with aspect kept', () => {
    const c = ctx(only('a'));
    const down = pointerDown(c, [1, -0.5], { shift: false });
    const move = pointerMove(c, down.gesture, [3, -0.5], { shift: false });
    expect(move.preview!.templates[0]).toMatchObject({ w: 4, h: 2 });
    const up = pointerUp(c, move.gesture, [3, -0.5], { shift: false });
    expect(up.action).toMatchObject({ type: 'resizeNode', id: 'a', w: 4, h: 2 });
    expect(reduce(doc, up.action!).bonds[0].from.anchor).toEqual([2, 0]);
  });
  it('Shift resizes a corner freely', () => {
    const c = ctx(only('a'));
    const down = pointerDown(c, [1, -0.5], { shift: false });
    const up = pointerUp(c, down.gesture, [3, -0.5], { shift: true });
    expect(up.action).toMatchObject({ w: 4, h: 1 });
  });
  it('under the 3 px dead zone nothing is committed', () => {
    const c = ctx(only('a'));
    const down = pointerDown(c, [1, -0.5], { shift: false });
    expect(pointerUp(c, down.gesture, [1.05, -0.5], { shift: false }).action).toBeUndefined();
  });
});

describe('hover and cursors', () => {
  it('hoverTarget: label over shape over bond; handle first when a single shape is selected', () => {
    expect(hoverTarget(ctx(), [1.5, 0.8])).toEqual({ kind: 'label', id: 'l' });
    expect(hoverTarget(ctx(), [0, 0])).toEqual({ kind: 'node', id: 'a' });
    expect(hoverTarget(ctx(), [3.5, 0.05])).toEqual({ kind: 'bond', id: 'k' });
    expect(hoverTarget(ctx(), [3.5, 3])).toBeNull();
    expect(hoverTarget(ctx(only('a')), [1, -0.5])).toEqual({ kind: 'handle', id: 'a', handle: 'se' });
  });
  it('bond tool never reports handles', () => {
    expect(hoverTarget(ctx(only('a'), { kind: 'bond', bondType: 'single' }), [1, -0.5])).toEqual({ kind: 'node', id: 'a' });
  });
  it('cursorFor follows the table', () => {
    const sel = { kind: 'select' } as const;
    const bond = { kind: 'bond', bondType: 'single' } as const;
    expect(cursorFor(sel, { kind: 'node', id: 'a' })).toBe('move');
    expect(cursorFor(sel, { kind: 'label', id: 'l' })).toBe('move');
    expect(cursorFor(sel, { kind: 'bond', id: 'k' })).toBe('pointer');
    expect(cursorFor(sel, null)).toBe('default');
    expect(cursorFor(bond, { kind: 'node', id: 'a' })).toBe('crosshair');
    expect(cursorFor(bond, { kind: 'bond', id: 'k' })).toBe('pointer');
    expect(cursorFor(bond, { kind: 'label', id: 'l' })).toBe('default');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 'se' })).toBe('nwse-resize');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 'nw' })).toBe('nwse-resize');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 'ne' })).toBe('nesw-resize');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 'sw' })).toBe('nesw-resize');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 'n' })).toBe('ns-resize');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 's' })).toBe('ns-resize');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 'e' })).toBe('ew-resize');
    expect(cursorFor(sel, { kind: 'handle', id: 'a', handle: 'w' })).toBe('ew-resize');
  });
});

describe('resize grab offset', () => {
  it('pressing off-centre on a handle does not jump the shape', () => {
    const c = ctx(only('a'));
    // se handle is at (1,-0.5); press 0.1 right and 0.1 below it (inside hitTol)
    const down = pointerDown(c, [1.1, -0.6], { shift: false });
    // moving 1 unit right moves the handle 1 unit: w 2 -> 3; Shift makes it free, so h stays 1
    const up = pointerUp(c, down.gesture, [2.1, -0.6], { shift: true });
    expect(up.action).toMatchObject({ w: 3, h: 1 });
    // the dead-zone exit does not change the box beyond the handle's own movement
    const small = pointerUp(c, down.gesture, [1.1 + 0.2, -0.6], { shift: true });
    expect(small.action).toMatchObject({ w: 2.2 });
  });
});

describe('handles on the visible part of a shape', () => {
  // Visible part of shape a (x -1..1, y -0.5..0.5): x -0.5..0.5, y -0.1..0.3.
  const insets = { left: 0.25, top: 0.2, right: 0.25, bottom: 0.4 };
  const fitted = (selection: Selection = only('a')): Ctx => ({ ...ctx(selection), insetsOf: (n) => (n.id === 'a' ? insets : undefined) });
  it('handlePoint and hitHandle use the visible part', () => {
    const near = (p: number[], q: number[]) => p.forEach((v, i) => expect(v).toBeCloseTo(q[i]));
    near(handlePoint(doc.templates[0], 'se', insets), [0.5, -0.1]);
    near(handlePoint(doc.templates[0], 'n', insets), [0, 0.3]);
    expect(hitHandle(doc.templates[0], [0.52, -0.12], 0.15, insets)).toBe('se');
    expect(hitHandle(doc.templates[0], [1, -0.5], 0.15, insets)).toBeNull();
  });
  it('a press on the fitted corner starts a resize; the old box corner does not', () => {
    expect(pointerDown(fitted(), [0.5, -0.1], { shift: false }).gesture).toMatchObject({ kind: 'resize', handle: 'se' });
    expect(pointerDown(fitted(), [1, -0.5], { shift: false }).gesture.kind).not.toBe('resize');
  });
  it('the hovered shape shows the fitted handle', () => {
    expect(hoverTarget(fitted(EMPTY_SELECTION), [0.5, -0.1])).toEqual({ kind: 'handle', id: 'a', handle: 'se' });
  });
  it('dragging the fitted corner moves the visible corner to the pointer; the real box follows', () => {
    const down = pointerDown(fitted(), [0.5, -0.1], { shift: false });
    const move = pointerMove(fitted(), down.gesture, [1.5, -0.5]);
    const a = move.preview!.templates[0];
    expect(a.x).toBeCloseTo(0.5);
    expect(a.y).toBeCloseTo(-0.3);
    expect(a.w).toBeCloseTo(4);
    expect(a.h).toBeCloseTo(2);
  });
});
