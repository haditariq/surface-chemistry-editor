import { describe, expect, it } from 'vitest';
import { cursorFor, hoverTarget, pointerDown, pointerMove, pointerUp, textTarget } from '../../src/canvas/gestures';
import type { Ctx } from '../../src/canvas/gestures';
import type { Doc, Selection } from '../../src/model/types';
import { EMPTY_SELECTION } from '../../src/model/types';
import { mixedDoc } from '../model/mixedDoc';

// t1: shape at (0,0) 1x1; m1: a1 C (3,0) – a2 O (4,0); b1: t1–a1.
const doc: Doc = mixedDoc();
const make = (tool: Ctx['tool'], selection: Selection = EMPTY_SELECTION, d: Doc = doc): Ctx => ({
  doc: d, tool, selection, labelSizes: new Map(), hitTol: 0.15,
});
const ctxBond = make({ kind: 'bond', bondType: 'single' });
const ctxSelect = make({ kind: 'select' });
const ctxText = make({ kind: 'text' });
const noMods = { shift: false };
const shift = { shift: true };

describe('bond tool on molecules', () => {
  it('bond tool: drag from a shape to an atom connects them', () => {
    const g = pointerDown(ctxBond, [0, 0], noMods).gesture;
    expect(pointerUp(ctxBond, g, [3, 0]).action).toMatchObject({ type: 'connect', from: { node: 't1' }, to: { node: 'a1', anchor: [0, 0] } });
  });
  it('bond tool: atom to atom does nothing', () => {
    const g = pointerDown(ctxBond, [3, 0], noMods).gesture;
    expect(pointerUp(ctxBond, g, [4, 0]).action).toBeUndefined();
  });
  it('press on an atom starts a bond from the atom with anchor [0,0]; release on a shape connects', () => {
    const g = pointerDown(ctxBond, [4.05, 0.05], noMods).gesture;
    expect(g).toMatchObject({ kind: 'bond', from: { node: 'a2', anchor: [0, 0] } });
    expect(pointerUp(ctxBond, g, [0.2, 0.1]).action).toMatchObject({ type: 'connect', from: { node: 'a2', anchor: [0, 0] }, to: { node: 't1' } });
  });
  it('release on the same atom does nothing', () => {
    const g = pointerDown(ctxBond, [4, 0], noMods).gesture;
    expect(pointerUp(ctxBond, g, [4.1, 0.1]).action).toBeUndefined();
  });
  it('press on a molecule bond starts nothing (atom–atom bonds are locked)', () => {
    expect(pointerDown(ctxBond, [3.5, 0], noMods).gesture.kind).toBe('idle');
  });
  it('hover: an atom outranks a shape under it; cursor is crosshair over an atom, default over a molecule bond', () => {
    const over: Doc = { ...doc, templates: [{ id: 't2', templateId: 2, x: 3, y: 0, w: 1, h: 1 }, ...doc.templates] };
    expect(hoverTarget(make(ctxBond.tool, EMPTY_SELECTION, over), [3, 0])).toEqual({ kind: 'atom', id: 'a1' });
    expect(cursorFor(ctxBond.tool, hoverTarget(ctxBond, [3, 0]))).toBe('crosshair');
    expect(hoverTarget(ctxBond, [3.5, 0])).toEqual({ kind: 'molecule', id: 'm1' });
    expect(cursorFor(ctxBond.tool, hoverTarget(ctxBond, [3.5, 0]))).toBe('default');
  });
});

describe('select tool on molecules', () => {
  it('select tool: press on a molecule bond selects the molecule and drags it as one', () => {
    const r = pointerDown(ctxSelect, [3.5, 0], noMods);
    expect(r.selection).toEqual({ ...EMPTY_SELECTION, molecules: ['m1'] });
    expect(pointerUp(ctxSelect, r.gesture, [4.5, 1]).action).toEqual({ type: 'moveNodes', ids: [], molecules: ['m1'], delta: [1, 1] });
  });
  it('the drag preview moves the atoms', () => {
    const r = pointerDown(ctxSelect, [3, 0], noMods);
    const preview = pointerMove(ctxSelect, r.gesture, [3, 1]).preview!;
    expect(preview.molecules![0].atoms.map((a) => [a.x, a.y])).toEqual([[3, 1], [4, 1]]);
  });
  it('pressing a molecule that is selected with a shape drags both', () => {
    const c = make({ kind: 'select' }, { ...EMPTY_SELECTION, nodes: ['t1'], molecules: ['m1'] });
    const r = pointerDown(c, [4, 0], noMods);
    expect(r.selection).toBeUndefined();
    expect(pointerUp(c, r.gesture, [5, 0]).action).toEqual({ type: 'moveNodes', ids: ['t1'], molecules: ['m1'], delta: [1, 0] });
  });
  it('pressing a selected shape drags the selected molecules too', () => {
    const c = make({ kind: 'select' }, { ...EMPTY_SELECTION, nodes: ['t1'], molecules: ['m1'] });
    const r = pointerDown(c, [0, 0], noMods);
    expect(pointerUp(c, r.gesture, [0, 1]).action).toEqual({ type: 'moveNodes', ids: ['t1'], molecules: ['m1'], delta: [0, 1] });
  });
  it('Shift toggles a molecule in and out of the selection', () => {
    const withShape = make({ kind: 'select' }, { ...EMPTY_SELECTION, nodes: ['t1'] });
    expect(pointerDown(withShape, [3.5, 0], shift).selection).toEqual({ ...EMPTY_SELECTION, nodes: ['t1'], molecules: ['m1'] });
    const both = make({ kind: 'select' }, { ...EMPTY_SELECTION, nodes: ['t1'], molecules: ['m1'] });
    const r = pointerDown(both, [3.5, 0], shift);
    expect(r.selection).toEqual({ ...EMPTY_SELECTION, nodes: ['t1'] });
    expect(r.gesture.kind).toBe('idle');
  });
  it('Shift-adding a shape keeps the selected molecules', () => {
    const c = make({ kind: 'select' }, { ...EMPTY_SELECTION, molecules: ['m1'] });
    expect(pointerDown(c, [0, 0], shift).selection).toEqual({ ...EMPTY_SELECTION, nodes: ['t1'], molecules: ['m1'] });
  });
  it('a shape drag with no molecules selected has no molecules field', () => {
    const r = pointerDown(ctxSelect, [0, 0], noMods);
    expect(pointerUp(ctxSelect, r.gesture, [1, 0]).action).toEqual({ type: 'moveNodes', ids: ['t1'], delta: [1, 0] });
  });
  it('the rubber band selects molecules lying fully inside it', () => {
    const g = pointerDown(ctxSelect, [2.5, -1], noMods).gesture;
    expect(pointerUp(ctxSelect, g, [4.5, 1]).selection).toEqual({ ...EMPTY_SELECTION, molecules: ['m1'] });
    const partial = pointerDown(ctxSelect, [2.5, -1], noMods).gesture;
    expect(pointerUp(ctxSelect, partial, [3.5, 1]).selection).toEqual(EMPTY_SELECTION);
  });
  it('a Shift rubber band adds molecules to the selection', () => {
    const c = make({ kind: 'select' }, { ...EMPTY_SELECTION, nodes: ['t1'] });
    const g = pointerDown(c, [2.5, -1], shift).gesture;
    expect(pointerUp(c, g, [4.5, 1]).selection).toEqual({ ...EMPTY_SELECTION, nodes: ['t1'], molecules: ['m1'] });
  });
  it('hover: atoms and molecule bonds hover as the molecule (never as a bond); cursor is move', () => {
    expect(hoverTarget(ctxSelect, [3, 0])).toEqual({ kind: 'molecule', id: 'm1' });
    expect(hoverTarget(ctxSelect, [3.5, 0])).toEqual({ kind: 'molecule', id: 'm1' });
    expect(cursorFor(ctxSelect.tool, hoverTarget(ctxSelect, [3.5, 0]))).toBe('move');
  });
  it('a shape drawn over an atom wins over the molecule', () => {
    const over: Doc = { ...doc, templates: [...doc.templates, { id: 't2', templateId: 2, x: 3, y: 0, w: 1, h: 1 }] };
    expect(hoverTarget(make({ kind: 'select' }, EMPTY_SELECTION, over), [3, 0])).toEqual({ kind: 'node', id: 't2' });
  });
});

describe('text tool and molecules', () => {
  it('text tool ignores atoms', () => { expect(textTarget(ctxText, [3, 0])).toBeNull(); });
  it('text tool: atoms and molecules are no hover targets', () => {
    expect(hoverTarget(ctxText, [3, 0])).toBeNull();
    expect(hoverTarget(ctxText, [3.5, 0])).toBeNull();
  });
});

describe('bond tool on a locked R# atom', () => {
  // As mixedDoc, with a3 R# (5,0) bonded to a2, and a shape t2 under it.
  const base = mixedDoc();
  const m = base.molecules![0];
  const locked: Doc = {
    ...base,
    molecules: [{
      ...m,
      atoms: [...m.atoms, { id: 'a3', symbol: 'R#', x: 5, y: 0, z: 0, charge: 0, src: 3, tail: '' }],
      bonds: [...m.bonds, { id: 'mb2', a: 'a2', b: 'a3', code: 1, stereo: 0, src: 2, tail: '' }],
    }],
  };
  const bondCtx = make({ kind: 'bond', bondType: 'single' }, EMPTY_SELECTION, locked);
  it('no bond ends on it', () => {
    const g = pointerDown(bondCtx, [0, 0], noMods).gesture;
    expect(pointerUp(bondCtx, g, [5, 0]).action).toBeUndefined();
    expect(pointerUp(bondCtx, g, [4, 0]).action).toMatchObject({ type: 'connect', to: { node: 'a2' } });
  });
  it('no bond starts on it', () => {
    expect(pointerDown(bondCtx, [5, 0], noMods).gesture.kind).toBe('idle');
  });
  it('it hovers as its molecule, without the crosshair', () => {
    const hover = hoverTarget(bondCtx, [5, 0]);
    expect(hover).toEqual({ kind: 'molecule', id: 'm1' });
    expect(cursorFor(bondCtx.tool, hover)).toBe('default');
  });
  it('the select tool still picks and moves the whole molecule by it', () => {
    expect(pointerDown(make({ kind: 'select' }, EMPTY_SELECTION, locked), [5, 0], noMods).selection).toMatchObject({ molecules: ['m1'] });
  });
});
