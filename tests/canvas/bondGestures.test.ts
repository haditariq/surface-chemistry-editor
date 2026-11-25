import { describe, expect, it } from 'vitest';
import { pointerDown, pointerMove, pointerUp } from '../../src/canvas/gestures';
import type { Ctx } from '../../src/canvas/gestures';
import { reduce } from '../../src/model/reducer';
import type { BondType, Doc, Vec } from '../../src/model/types';
import { EMPTY_SELECTION } from '../../src/model/types';

const doc: Doc = {
  templates: [
    { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 2 },
    { id: 'b', templateId: 1, x: 5, y: 0, w: 2, h: 2 },
  ],
  bonds: [],
  labels: [],
};
const withBond: Doc = {
  ...doc,
  bonds: [{ id: 'k', type: 'single', from: { node: 'a', anchor: [1, 0] }, to: { node: 'b', anchor: [-1, 0] } }],
};
const ctx = (d: Doc = doc, bondType: BondType = 'double'): Ctx => ({
  doc: d, tool: { kind: 'bond', bondType }, selection: EMPTY_SELECTION, labelSizes: new Map(), hitTol: 0.15,
});
const mods = { shift: false };
function drag(c: Ctx, from: Vec, to: Vec) {
  const down = pointerDown(c, from, mods);
  const move = pointerMove(c, down.gesture, to);
  const up = pointerUp(c, move.gesture, to);
  return { down, move, up };
}

describe('bond gestures', () => {
  it('drag shape->shape creates bond with anchors at press/release', () => {
    const { down, up } = drag(ctx(), [0.5, 0.25], [4.5, -0.5]);
    expect(down.gesture.kind).toBe('bond');
    expect(up.action).toMatchObject({
      type: 'connect', bondType: 'double',
      from: { node: 'a', anchor: [0.5, 0.25] }, to: { node: 'b', anchor: [-0.5, -0.5] },
    });
    expect(reduce(doc, up.action!).bonds).toHaveLength(1);
  });

  it('release on empty creates nothing', () => {
    expect(drag(ctx(), [0.5, 0], [3, 3]).up.action).toBeUndefined();
  });

  it('release on same shape creates nothing', () => {
    expect(drag(ctx(), [0.5, 0], [-0.5, 0.5]).up.action).toBeUndefined();
  });

  it('click bond with single tool cycles', () => {
    const c = ctx(withBond, 'single');
    const { up } = drag(c, [2.5, 0.02], [2.5, 0.02]);
    expect(up.action).toEqual({ type: 'clickBond', id: 'k', tool: 'single' });
    expect(reduce(withBond, up.action!).bonds[0].type).toBe('double');
  });

  it('click bond with another type sets that type', () => {
    const { up } = drag(ctx(withBond, 'dative'), [2.5, 0], [2.5, 0]);
    expect(reduce(withBond, up.action!).bonds[0].type).toBe('dative');
  });

  it('a bond drag under 3 px on a bond is a click', () => {
    const { up } = drag(ctx(withBond, 'single'), [2.5, 0], [2.5 + 0.05, 0]);
    expect(up.action).toMatchObject({ type: 'clickBond', id: 'k' });
  });

  it('a bond drag under 3 px on a shape does nothing', () => {
    expect(drag(ctx(), [0.5, 0], [0.55, 0]).up.action).toBeUndefined();
  });

  it('a connect drag only emits the connect action: no selection change (the tool is not touched here)', () => {
    const { down, up } = drag(ctx(), [0.5, 0], [4.5, 0]);
    expect(up.action?.type).toBe('connect');
    expect(up.selection).toBeUndefined();
    expect(down.selection).toBeUndefined();
  });

  it('in bond mode, dragging a shape does not move it', () => {
    const { move, up } = drag(ctx(), [0.5, 0], [1.5, 1]);
    expect(move.preview).toBeUndefined();
    expect(up.action?.type).not.toBe('moveNodes');
  });

  it('press on empty canvas in bond mode does nothing (no rubber band)', () => {
    expect(pointerDown(ctx(), [3, 3], mods).gesture.kind).toBe('idle');
  });

  it('move updates the cursor for the preview line', () => {
    const g = pointerDown(ctx(), [0.5, 0], mods).gesture;
    expect(pointerMove(ctx(), g, [3, 1]).gesture).toMatchObject({ kind: 'bond', cursor: [3, 1] });
  });
});

describe('select drag dead zone', () => {
  const sctx = (): Ctx => ({ doc, tool: { kind: 'select' }, selection: EMPTY_SELECTION, labelSizes: new Map(), hitTol: 0.15 });
  it('a shape drag under 3 px commits nothing', () => {
    const { up } = drag(sctx(), [0.2, 0.1], [0.2 + 0.05, 0.1]);
    expect(up.action).toBeUndefined();
  });
  it('a shape drag over 3 px commits the full delta', () => {
    const { up } = drag(sctx(), [0.2, 0.1], [0.2 + 0.1, 0.1]);
    expect(up.action).toEqual({ type: 'moveNodes', ids: ['a'], delta: [expect.closeTo(0.1, 6), 0] });
  });
});
