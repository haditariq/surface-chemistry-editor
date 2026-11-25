import { describe, it, expect } from 'vitest';
import { nodeRect, anchorWorld, worldToAnchor, visibleSegment, hitNode, hitBond, hitLabel, nodesInRect } from '../../src/geometry/geometry';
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
