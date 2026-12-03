import { describe, it, expect } from 'vitest';
import { nodeRect, anchorWorld, worldToAnchor, visibleSegment, hitNode, hitBond, hitLabel, nodesInRect, bondDrawSegment, endWorld, resolveEnd, hitAtom, hitMolecule, moleculesInRect, docBounds, fitBounds, externalBondOrders, externalBondCounts } from '../../src/geometry/geometry';
import { mixedDoc } from '../model/mixedDoc';
import { bondPrimitives } from '../../src/geometry/bondShapes';
import { BOND_TYPES } from '../../src/model/bondTypes';
import type { Doc, TemplateNode } from '../../src/model/types';

const node = (id: string, x: number, y: number, w = 2, h = 1): TemplateNode => ({ id, templateId: 0, x, y, w, h });
const docOf = (templates: TemplateNode[], bonds: Doc['bonds'] = [], labels: Doc['labels'] = []): Doc => ({ templates, bonds, labels });
const bond = (a: string, b: string) => ({ id: 'b', type: 'single' as const, from: { node: a, anchor: [0, 0] as [number, number] }, to: { node: b, anchor: [0, 0] as [number, number] } });

describe('geometry', () => {
  it('nodeRect/anchorWorld/worldToAnchor', () => {
    const n = node('a', 5, 5);
    expect(nodeRect(n)).toEqual({ x0: 4, y0: 4.5, x1: 6, y1: 5.5 });
    expect(anchorWorld(n, [1, 0.2])).toEqual([6, 5.2]);
    expect(worldToAnchor(n, [100, 5])).toEqual([1, 0]);
  });
  it('visibleSegment for two separated nodes starts/ends on edges', () => {
    const d = docOf([node('a', 0, 0), node('b', 5, 0)], [bond('a', 'b')]);
    expect(visibleSegment(d, d.bonds[0])).toEqual([[1, 0], [4, 0]]);
  });
  it('visibleSegment null when rects overlap the line fully', () => {
    const d = docOf([node('a', 0, 0), node('b', 1, 0)], [bond('a', 'b')]);
    expect(visibleSegment(d, d.bonds[0])).toBeNull();
  });
  it('hitNode returns topmost', () => {
    const d = docOf([node('a', 0, 0), node('b', 0, 0)]);
    expect(hitNode(d, [0, 0])).toBe('b');
    expect(hitNode(d, [9, 9])).toBeNull();
  });
  it('hitBond uses visible segment', () => {
    const d = docOf([node('a', 0, 0), node('b', 5, 0)], [bond('a', 'b')]);
    expect(hitBond(d, [2.5, 0.1], 0.2)).toBe('b');
    expect(hitBond(d, [2.5, 1], 0.2)).toBeNull();
  });
  it('hitLabel uses left-middle anchored box', () => {
    const d = docOf([node('a', 0, 0)], [], [{ id: 'l', node: 'a', offset: [1, 0], runs: [] }]);
    const sizes = new Map([['l', { w: 2, h: 1 }]]);
    expect(hitLabel(d, [2, 0.4], sizes)).toBe('l');
    expect(hitLabel(d, [0.5, 0], sizes)).toBeNull();
  });
  it('nodesInRect requires full containment', () => {
    const d = docOf([node('a', 0, 0), node('b', 5, 0)]);
    expect(nodesInRect(d, [-1.1, -1], [1.1, 1])).toEqual(['a']);
    expect(nodesInRect(d, [-0.5, -1], [1.1, 1])).toEqual([]);
    expect(nodesInRect(d, [1.1, 1], [-1.1, -1])).toEqual(['a']);
  });
});

describe('bondPrimitives', () => {
  it('double gives 2 lines 0.15 apart', () => {
    const p = bondPrimitives('double', [0, 0], [1, 0]);
    expect(p).toHaveLength(2);
    if (p[0].kind !== 'line' || p[1].kind !== 'line') throw new Error();
    expect(Math.abs(p[0].a[1] - p[1].a[1])).toBeCloseTo(0.15);
  });
  it('wedge polygon tip equals a', () => {
    const p = bondPrimitives('singleUp', [0, 0], [2, 0]);
    expect(p[0].kind).toBe('polygon');
    if (p[0].kind === 'polygon') expect(p[0].pts[0]).toEqual([0, 0]);
  });
  it('singleDown has 7 lines', () => {
    expect(bondPrimitives('singleDown', [0, 0], [2, 0])).toHaveLength(7);
  });
  it('every BondType returns ≥1 primitive', () => {
    for (const info of BOND_TYPES) expect(bondPrimitives(info.type, [0, 0], [1, 1]).length).toBeGreaterThanOrEqual(1);
  });
});

import { bondDrawSegment as _bds } from '../../src/geometry/geometry';
describe('bondDrawSegment', () => {
  const doc = {
    templates: [
      { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 2 },
      { id: 'b', templateId: 1, x: 0, y: 10, w: 2, h: 2 },
    ],
    bonds: [] as any[], labels: [] as any[],
  };
  const bond = (type: string) => ({ id: 'x', type, from: { node: 'a', anchor: [0, 0] }, to: { node: 'b', anchor: [0, 0] } }) as any;
  it('plain types run anchor to anchor', () => {
    expect(_bds(doc as any, bond('single'))).toEqual([[0, 0], [0, 10]]);
  });
  it('decorated types use the visible segment', () => {
    expect(_bds(doc as any, bond('dative'))).toEqual([[0, 1], [0, 9]]);
  });
  it('missing node gives null', () => {
    expect(_bds({ ...doc, templates: [] } as any, bond('single'))).toBeNull();
  });
});

describe('geometry: atom bond ends', () => {
  const doc = mixedDoc();
  it('resolves atom ends and draws shape–atom bonds to the atom centre', () => {
    expect(endWorld(doc, { node: 'a1', anchor: [0, 0] })).toEqual([3, 0]);
    expect(bondDrawSegment(doc, doc.bonds[0])).toEqual([[0, 0], [3, 0]]);
  });
  it('resolveEnd tells shapes from atoms and returns null for unknown ids', () => {
    expect(resolveEnd(doc, { node: 't1', anchor: [0, 0] })).toEqual({ kind: 'shape', node: doc.templates[0] });
    expect(resolveEnd(doc, { node: 'a2', anchor: [0, 0] })).toMatchObject({ kind: 'atom', atom: { id: 'a2' }, molecule: { id: 'm1' } });
    expect(resolveEnd(doc, { node: 'zz', anchor: [0, 0] })).toBeNull();
  });
  it('visibleSegment clips only the shape side; the atom side ends at the atom', () => {
    expect(visibleSegment(doc, doc.bonds[0])).toEqual([[0.5, 0], [3, 0]]);
  });
});

describe('molecule hit testing and bounds', () => {
  const ethanolDoc = (): Doc => ({
    templates: [], bonds: [], labels: [],
    molecules: [{
      id: 'm1',
      atoms: [
        { id: 'c1', symbol: 'C', x: 0, y: 0, z: 0, charge: 0, tail: '' },
        { id: 'c2', symbol: 'C', x: 1, y: 0, z: 0, charge: 0, tail: '' },
        { id: 'o', symbol: 'O', x: 2, y: 0, z: 0, charge: 0, tail: '' },
      ],
      bonds: [
        { id: 'mb1', a: 'c1', b: 'c2', code: 1, stereo: 0, tail: '' },
        { id: 'mb2', a: 'c2', b: 'o', code: 1, stereo: 0, tail: '' },
      ],
      props: [],
    }],
  });
  it('hitAtom and moleculesInRect', () => {
    const d = ethanolDoc();
    expect(hitAtom(d, [2.1, 0.1], 0.15)).toBe('o');
    expect(moleculesInRect(d, [-1, -1], [3, 1])).toEqual(['m1']);
    expect(moleculesInRect(d, [-1, -1], [1.5, 1])).toEqual([]);
  });
  it('hitAtom picks the nearest atom within max(tol, 0.25), else null', () => {
    const d = ethanolDoc();
    expect(hitAtom(d, [1.2, 0], 0.05)).toBe('c2');
    expect(hitAtom(d, [1.5, 0.3], 0.05)).toBeNull();
    expect(hitAtom(d, [1.5, 0], 0.6)).toBe('c2'); // equidistant: first atom wins ties
  });
  it('hitMolecule hits atoms and bonds', () => {
    const d = ethanolDoc();
    expect(hitMolecule(d, [2.1, 0.1], 0.05)).toBe('m1');
    expect(hitMolecule(d, [0.5, 0.05], 0.1)).toBe('m1');
    expect(hitMolecule(d, [0.5, 0.5], 0.1)).toBeNull();
  });
  it('docBounds includes atoms', () => {
    expect(docBounds(ethanolDoc())).toEqual({ x0: 0, y0: 0, x1: 2, y1: 0 });
  });
  it('docBounds covers shape boxes and atoms, null when empty', () => {
    expect(docBounds(mixedDoc())).toEqual({ x0: -0.5, y0: -0.5, x1: 4, y1: 0.5 });
    expect(docBounds(docOf([]))).toBeNull();
    expect(docBounds(docOf([node('a', 5, 5)]))).toEqual({ x0: 4, y0: 4.5, x1: 6, y1: 5.5 });
  });
});

describe('fit bounds, external bond orders and labelled shape–atom ends', () => {
  const atomDoc = (atoms: Array<[string, string, number, number]>, bonds: Doc['bonds'] = [], templates: TemplateNode[] = []): Doc => ({
    templates, bonds, labels: [],
    molecules: [{ id: 'm1', atoms: atoms.map(([id, symbol, x, y]) => ({ id, symbol, x, y, z: 0, charge: 0, tail: '' })), bonds: [], props: [] }],
  });
  const sa = (id: string, shape: string, atomId: string, type: Doc['bonds'][number]['type'] = 'single') =>
    ({ id, type, from: { node: shape, anchor: [0, 0] as [number, number] }, to: { node: atomId, anchor: [0, 0] as [number, number] } });
  it('fitBounds pads atoms by 0.5 per side and leaves shape-only docs unchanged', () => {
    expect(fitBounds(atomDoc([['a', 'C', 1, 2]]))).toEqual({ x0: 0.5, y0: 1.5, x1: 1.5, y1: 2.5 });
    expect(fitBounds(atomDoc([['a', 'C', 0, 0], ['b', 'C', 2, 0]]))).toEqual({ x0: -0.5, y0: -0.5, x1: 2.5, y1: 0.5 });
    expect(fitBounds(docOf([node('a', 5, 5)]))).toEqual(docBounds(docOf([node('a', 5, 5)])));
    expect(fitBounds(docOf([]))).toBeNull();
  });
  it('externalBondOrders sums shape–atom bond orders per atom', () => {
    const d = atomDoc([['o', 'O', 3, 0], ['c', 'C', 4, 0]], [sa('b1', 't', 'o'), sa('b2', 't', 'o', 'aromatic'), sa('b3', 't', 'c', 'dative')], [node('t', 0, 0)]);
    expect(externalBondOrders(d, d.molecules![0])).toEqual(new Map([['o', 2.5], ['c', 0]]));
  });
  it('externalBondCounts counts shape–atom bonds per atom', () => {
    const d = atomDoc([['o', 'O', 3, 0], ['c', 'C', 4, 0]], [sa('b1', 't', 'o'), sa('b2', 't', 'o', 'aromatic'), sa('b3', 't', 'c', 'dative')], [node('t', 0, 0)]);
    expect(externalBondCounts(d, d.molecules![0])).toEqual(new Map([['o', 2], ['c', 1]]));
  });
  it('shape–atom bond ends pull back to the label box at a labelled atom only', () => {
    const t = node('t', 0, 0, 1, 1);
    const withO = atomDoc([['o', 'O', 3, 0]], [sa('b', 't', 'o')], [t]);
    const [p, q] = bondDrawSegment(withO, withO.bonds[0])!;
    expect(p).toEqual([0, 0]);
    expect(q[0]).toBeCloseTo(2.705, 9);
    const vs = visibleSegment(withO, withO.bonds[0])!;
    expect(vs[0][0]).toBeCloseTo(0.5, 9);
    expect(vs[1][0]).toBeCloseTo(2.705, 9);
    const withC = atomDoc([['c', 'C', 3, 0]], [sa('b', 't', 'c'), sa('b2', 't2', 'c')], [t, node('t2', 6, 0, 1, 1)]);
    // Bonded to two shapes, so the carbon is neither isolated nor terminal and has no label.
    expect(bondDrawSegment(withC, withC.bonds[0])).toEqual([[0, 0], [3, 0]]);
  });
});
