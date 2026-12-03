import { describe, expect, it } from 'vitest';
import { pointerDown, pointerMove, pointerUp } from '../../src/canvas/gestures';
import type { Ctx } from '../../src/canvas/gestures';
import { reduce } from '../../src/model/reducer';
import type { Doc, Selection, Vec } from '../../src/model/types';
import { EMPTY_SELECTION } from '../../src/model/types';

const doc: Doc = {
  templates: [
    { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 2 },
    { id: 'b', templateId: 1, x: 5, y: 0, w: 2, h: 2 },
  ],
  bonds: [{ id: 'k', type: 'single', from: { node: 'a', anchor: [0, 0] }, to: { node: 'b', anchor: [0, 0] } }],
  labels: [{ id: 'l', node: 'a', offset: [1.25, 0], runs: [{ text: 'Pt' }] }],
};
const ctx = (selection: Selection = EMPTY_SELECTION): Ctx => ({
  doc, tool: { kind: 'select' }, selection, labelSizes: new Map([['l', { w: 1, h: 0.5 }]]), hitTol: 0.15,
});
const noMods = { shift: false };

function drag(c: Ctx, from: Vec, to: Vec, mods = noMods) {
  const down = pointerDown(c, from, mods);
  const move = pointerMove(c, down.gesture, to);
  const up = pointerUp(c, move.gesture, to);
  return { down, move, up };
}

describe('select gestures', () => {
  it('drag one shape produces one moveNodes with total delta', () => {
    const { down, move, up } = drag(ctx(), [0.2, 0.1], [1.2, 0.6]);
    expect(down.selection).toEqual({ nodes: ['a'], bonds: [], labels: [], molecules: [] });
    expect(move.preview!.templates[0]).toMatchObject({ x: 1, y: 0.5 });
    expect(up.action).toEqual({ type: 'moveNodes', ids: ['a'], delta: [1, 0.5] });
  });

  it('drag with zero total delta emits no action', () => {
    expect(drag(ctx(), [0.2, 0.1], [0.2, 0.1]).up.action).toBeUndefined();
  });

  it('drag selected group moves all selected', () => {
    const c = ctx({ nodes: ['a', 'b'], bonds: [], labels: [], molecules: [] });
    const { down, up } = drag(c, [0, 0.5], [0, 1.5]);
    expect(down.selection).toBeUndefined();
    expect(up.action).toEqual({ type: 'moveNodes', ids: ['a', 'b'], delta: [0, 1] });
    expect(reduce(doc, up.action!).templates.map((t) => t.y)).toEqual([1, 1]);
  });

  it('shift-press adds to selection', () => {
    const down = pointerDown(ctx({ nodes: ['a'], bonds: [], labels: [], molecules: [] }), [5, 0], { shift: true });
    expect(down.selection!.nodes.sort()).toEqual(['a', 'b']);
  });

  it('drag label moves only label', () => {
    const { down, up } = drag(ctx(), [1.5, 0.1], [2.5, 0.1]);
    expect(down.gesture.kind).toBe('dragLabel');
    expect(up.action).toEqual({ type: 'moveLabel', id: 'l', delta: [1, 0] });
  });

  it('press on a bond selects it', () => {
    const down = pointerDown(ctx(), [2.5, 0.05], noMods);
    expect(down.selection).toEqual({ nodes: [], bonds: ['k'], labels: [], molecules: [] });
  });

  it('rubber band selects fully contained', () => {
    const { down, up } = drag(ctx(), [-3, -3], [1.5, 3]);
    expect(down.gesture.kind).toBe('rubber');
    expect(up.selection).toEqual({ nodes: ['a'], bonds: [], labels: [], molecules: [] });
    expect(up.action).toBeUndefined();
  });

  it('click empty clears selection', () => {
    const c = ctx({ nodes: ['a'], bonds: [], labels: [], molecules: [] });
    const { up } = drag(c, [3, 5], [3, 5]);
    expect(up.selection).toEqual(EMPTY_SELECTION);
  });
});

describe('shift selection', () => {
  it('shift-click on a selected shape deselects it and starts no drag', () => {
    const down = pointerDown(ctx({ nodes: ['a', 'b'], bonds: [], labels: [], molecules: [] }), [5, 0], { shift: true });
    expect(down.selection).toEqual({ nodes: ['a'], bonds: [], labels: [], molecules: [] });
    expect(down.gesture.kind).toBe('idle');
  });
  it('shift-click on an unselected shape still adds it', () => {
    const down = pointerDown(ctx({ nodes: ['a'], bonds: [], labels: [], molecules: [] }), [5, 0], { shift: true });
    expect(down.selection!.nodes).toEqual(['a', 'b']);
  });
  it('shift + rubber band adds to the existing selection', () => {
    const c = ctx({ nodes: ['b'], bonds: [], labels: [], molecules: [] });
    const { up } = drag(c, [-3, -3], [1.5, 3], { shift: true });
    expect(up.selection!.nodes.sort()).toEqual(['a', 'b']);
  });
  it('plain rubber band replaces the selection', () => {
    const c = ctx({ nodes: ['b'], bonds: [], labels: [], molecules: [] });
    const { up } = drag(c, [-3, -3], [1.5, 3]);
    expect(up.selection!.nodes).toEqual(['a']);
  });
  it('shift-click on empty canvas keeps the selection', () => {
    const c = ctx({ nodes: ['a'], bonds: [], labels: [], molecules: [] });
    const { up } = drag(c, [3, 5], [3, 5], { shift: true });
    expect(up.selection!.nodes).toEqual(['a']);
  });
});
