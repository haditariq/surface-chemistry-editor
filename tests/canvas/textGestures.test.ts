import { describe, expect, it } from 'vitest';
import { cursorFor, hoverTarget, pointerDown, textClickTarget, textTarget } from '../../src/canvas/gestures';
import type { Ctx } from '../../src/canvas/gestures';
import type { Doc } from '../../src/model/types';
import { EMPTY_SELECTION } from '../../src/model/types';

const doc: Doc = {
  templates: [{ id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 2 }, { id: 'b', templateId: 1, x: 6, y: 0, w: 2, h: 2 }],
  bonds: [{ id: 'k', type: 'single', from: { node: 'a', anchor: [1, 0] }, to: { node: 'b', anchor: [-1, 0] } }],
  labels: [{ id: 'l', node: 'a', offset: [1.25, 0], runs: [{ text: 'Pt' }] }],
};
const ctx: Ctx = { doc, tool: { kind: 'text' }, selection: EMPTY_SELECTION, labelSizes: new Map([['l', { w: 1, h: 0.5 }]]), hitTol: 0.15 };

describe('text tool', () => {
  it('a click on a shape targets that shape', () => expect(textTarget(ctx, [6, 0.2])).toBe('b'));
  it('a click on a label targets the label’s shape', () => expect(textTarget(ctx, [1.5, 0])).toBe('a'));
  it('a click on a bond or empty canvas targets nothing', () => {
    expect(textTarget(ctx, [3, 0])).toBeNull();
    expect(textTarget(ctx, [3, 5])).toBeNull();
  });
  it('a press starts no gesture and changes no selection', () => {
    const r = pointerDown(ctx, [6, 0], { shift: false });
    expect(r.gesture.kind).toBe('idle');
    expect(r.selection).toBeUndefined();
  });
  it('hover ignores bonds; cursor is text over shapes and labels', () => {
    expect(hoverTarget(ctx, [3, 0])).toBeNull();
    expect(cursorFor(ctx.tool, hoverTarget(ctx, [6, 0]))).toBe('text');
    expect(cursorFor(ctx.tool, hoverTarget(ctx, [1.5, 0]))).toBe('text');
    expect(cursorFor(ctx.tool, null)).toBe('default');
  });
});

describe('text tool click with movement', () => {
  it('a click whose pointer stayed within the dead zone (3 px = 0.075 world) edits the shape', () => {
    expect(textClickTarget(ctx, [6, 0.2], [6.05, 0.2])).toBe('b');
  });
  it('a click whose pointer moved past the dead zone since pointerdown is ignored (not a miss)', () => {
    expect(textClickTarget(ctx, [5.5, 0.2], [6, 0.2])).toBeUndefined();
    expect(textClickTarget(ctx, [3, 4], [3, 5])).toBeUndefined();
  });
  it('a still click on empty canvas is a miss (null)', () => {
    expect(textClickTarget(ctx, [3, 5], [3, 5])).toBeNull();
  });
  it('without a recorded press it falls back to the click point', () => {
    expect(textClickTarget(ctx, null, [6, 0.2])).toBe('b');
  });
});
