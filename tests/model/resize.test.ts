import { describe, it, expect } from 'vitest';
import { reduce } from '../../src/model/reducer';
import { commit, createHistory, undo } from '../../src/model/history';
import { MIN_SIZE, resetSizeAction, resizeFromHandle } from '../../src/model/resize';
import type { Doc, TemplateNode } from '../../src/model/types';

const node: TemplateNode = { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 1 };
function doc(): Doc {
  return {
    templates: [node, { id: 'b', templateId: 1, x: 6, y: 0, w: 2, h: 1 }],
    bonds: [{ id: 'k', type: 'single', from: { node: 'a', anchor: [1, 0.25] }, to: { node: 'b', anchor: [-1, 0] } }],
    labels: [
      { id: 'l', node: 'a', offset: [1.25, 0], runs: [{ text: 'Pt' }] },
      { id: 'inner', node: 'b', offset: [0.5, 0.1], runs: [{ text: 'X' }] },
    ],
  };
}

describe('reduce resizeNode', () => {
  it('sets the box and scales attached anchors by (w1/w, h1/h)', () => {
    const next = reduce(doc(), { type: 'resizeNode', id: 'a', x: 1, y: 0.5, w: 4, h: 3 });
    expect(next.templates[0]).toMatchObject({ x: 1, y: 0.5, w: 4, h: 3 });
    expect(next.bonds[0].from.anchor).toEqual([2, 0.75]);
    expect(next.bonds[0].to.anchor).toEqual([-1, 0]); // other end untouched
    expect(next.templates[1]).toEqual(doc().templates[1]);
  });

  it('scales the anchors of bonds that end on the node (to side too)', () => {
    const next = reduce(doc(), { type: 'resizeNode', id: 'b', x: 6, y: 0, w: 4, h: 1 });
    expect(next.bonds[0].to.anchor).toEqual([-2, 0]);
  });

  it('keeps the label gap when the label sits beside the shape', () => {
    const next = reduce(doc(), { type: 'resizeNode', id: 'a', x: 0, y: 0, w: 4, h: 1 });
    expect(next.labels[0].offset).toEqual([2.25, 0]); // 1.25 + (4-2)/2
    const shrink = reduce(doc(), { type: 'resizeNode', id: 'a', x: 0, y: 0, w: 1, h: 1 });
    expect(shrink.labels[0].offset).toEqual([0.75, 0]);
  });

  it('shifts a label beside the shape on the left by the same gap rule (mirror)', () => {
    const d = doc();
    d.labels[0] = { ...d.labels[0], offset: [-1.5, 0] };
    const next = reduce(d, { type: 'resizeNode', id: 'a', x: 0, y: 0, w: 4, h: 1 });
    expect(next.labels[0].offset).toEqual([-2.5, 0]);
  });

  it('applies the gap rule to y with h, and leaves an inside label alone', () => {
    const d = doc();
    d.labels[0] = { ...d.labels[0], offset: [0, -0.9] };
    const next = reduce(d, { type: 'resizeNode', id: 'a', x: 0, y: 0, w: 2, h: 2 });
    expect(next.labels[0].offset).toEqual([0, -1.4]); // |y| >= h/2 -> -0.9 - (2-1)/2
    const inner = reduce(doc(), { type: 'resizeNode', id: 'b', x: 6, y: 0, w: 5, h: 5 });
    expect(inner.labels[1].offset).toEqual([0.5, 0.1]);
  });

  it('is a no-op for an unknown id and for an unchanged box', () => {
    const d = doc();
    expect(reduce(d, { type: 'resizeNode', id: 'zzz', x: 0, y: 0, w: 5, h: 5 })).toBe(d);
    expect(reduce(d, { type: 'resizeNode', id: 'a', x: 0, y: 0, w: 2, h: 1 })).toBe(d);
  });

  it('clamps to the minimum size', () => {
    const next = reduce(doc(), { type: 'resizeNode', id: 'a', x: 0, y: 0, w: 0, h: -3 });
    expect(next.templates[0].w).toBe(MIN_SIZE);
    expect(next.templates[0].h).toBe(MIN_SIZE);
  });

  it('is one undo step', () => {
    const h0 = createHistory(doc());
    const h1 = commit(h0, reduce(h0.present, { type: 'resizeNode', id: 'a', x: 1, y: 0, w: 4, h: 2 }));
    expect(h1.present).not.toBe(h0.present);
    expect(undo(h1).present).toBe(h0.present);
  });

  it('is deterministic', () => {
    const a = { type: 'resizeNode', id: 'a', x: 1, y: 0, w: 4, h: 2 } as const;
    expect(reduce(doc(), a)).toEqual(reduce(doc(), a));
  });
});

describe('resizeFromHandle', () => {
  it('se corner keeps aspect and fixes the opposite (nw) corner', () => {
    // node box x -1..1, y -0.5..0.5 ; drag se corner to (3, -0.5): width 4 -> scale 2 -> h 2
    const r = resizeFromHandle(node, 'se', [3, -0.5], false);
    expect(r.w).toBeCloseTo(4); expect(r.h).toBeCloseTo(2);
    expect(r.x - r.w / 2).toBeCloseTo(-1); expect(r.y + r.h / 2).toBeCloseTo(0.5);
  });

  it('shift resizes a corner freely', () => {
    const r = resizeFromHandle(node, 'se', [3, -0.5], true);
    expect(r).toMatchObject({ w: 4, h: 1 });
    expect(r.x).toBeCloseTo(1); expect(r.y).toBeCloseTo(0);
  });

  it('an edge handle stretches one dimension and keeps the opposite side', () => {
    const e = resizeFromHandle(node, 'e', [2, 9], false);
    expect(e.w).toBeCloseTo(3); expect(e.h).toBe(1);
    expect(e.x).toBeCloseTo(0.5); expect(e.y).toBe(0);
    const n = resizeFromHandle(node, 'n', [9, 1.5], false);
    expect(n.h).toBeCloseTo(2); expect(n.y).toBeCloseTo(0.5); expect(n.w).toBe(2);
    const w = resizeFromHandle(node, 'w', [-3, 0], false);
    expect(w.w).toBeCloseTo(4); expect(w.x).toBeCloseTo(-1);
  });

  it('clamps to the minimum when dragged past the opposite side', () => {
    const r = resizeFromHandle(node, 'e', [-5, 0], false);
    expect(r.w).toBe(MIN_SIZE);
    expect(r.x).toBeCloseTo(-1 + MIN_SIZE / 2);
    const c = resizeFromHandle(node, 'nw', [5, -5], false);
    expect(Math.min(c.w, c.h)).toBeGreaterThanOrEqual(MIN_SIZE - 1e-9);
    expect(c.w / c.h).toBeCloseTo(2);
  });

  it('has no maximum', () => {
    expect(resizeFromHandle(node, 'e', [1000, 0], false).w).toBeCloseTo(1001);
  });
});

describe('resetSizeAction', () => {
  it('goes back to the catalog size around the same centre', () => {
    const big: TemplateNode = { ...node, x: 3, y: 2, w: 5, h: 4 };
    expect(resetSizeAction(big, { w: 2, h: 1 })).toEqual({ type: 'resizeNode', id: 'a', x: 3, y: 2, w: 2, h: 1 });
  });
});

describe('resizeFromHandle on the visible part of a shape', () => {
  // Visible part of `node` (x -1..1, y -0.5..0.5): x -0.5..0.5, y -0.1..0.3.
  const insets = { left: 0.25, top: 0.2, right: 0.25, bottom: 0.4 };
  it('an edge handle moves that edge of the visible part to the pointer; the opposite visible edge stays', () => {
    expect(resizeFromHandle(node, 'e', [1.5, 0], false, insets)).toEqual({ x: 0.5, y: 0, w: 4, h: 1 });
  });
  it('a corner keeps the aspect ratio and the opposite visible corner', () => {
    const box = resizeFromHandle(node, 'se', [1.5, -0.5], false, insets);
    expect(box.x).toBeCloseTo(0.5);
    expect(box.y).toBeCloseTo(-0.3);
    expect(box.w).toBeCloseTo(4);
    expect(box.h).toBeCloseTo(2);
  });
  it('the visible part never gets smaller than MIN_SIZE', () => {
    const box = resizeFromHandle(node, 'e', [-5, 0], false, insets);
    expect(box.w * (1 - insets.left - insets.right)).toBeCloseTo(MIN_SIZE);
  });
  it('without insets it resizes the whole box as before', () => {
    expect(resizeFromHandle(node, 'e', [3, 0], false, undefined)).toEqual(resizeFromHandle(node, 'e', [3, 0], false));
  });
});

// The handle is drawn at handlePoint; resizeFromHandle must use the same visible box, or a drag that starts
// on the handle moves the edges it should not (seen in Chromium, whose measured margins do not round evenly).
describe('handle point and resize agree', () => {
  const shape: TemplateNode = { id: 'a', templateId: 93, x: 0, y: 0, w: 3, h: 1 };
  const insets = { left: 0, top: 0.019, right: 0.006, bottom: 0.038 };
  it('a free corner drag along x from the handle point keeps the height and the top edge', async () => {
    const { handlePoint } = await import('../../src/geometry/geometry');
    const q = handlePoint(shape, 'se', insets);
    const box = resizeFromHandle(shape, 'se', [q[0] + 1.6, q[1]], true, insets);
    expect(box.h).toBeCloseTo(1, 9);
    expect(box.y + box.h / 2).toBeCloseTo(0.5, 9);
  });
  it('a drop on the handle point it started from changes nothing', async () => {
    const { handlePoint } = await import('../../src/geometry/geometry');
    for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const) {
      const box = resizeFromHandle(shape, h, handlePoint(shape, h, insets), false, insets);
      expect([box.x, box.y, box.w, box.h].map((v) => Number(v.toFixed(9)))).toEqual([0, 0, 3, 1]);
    }
  });
});
