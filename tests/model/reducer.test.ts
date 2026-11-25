import { describe, it, expect } from 'vitest';
import { reduce } from '../../src/model/reducer';
import { bondTypeFromV2000, bondTypeFromV3000 } from '../../src/model/bondTypes';
import { EMPTY_DOC, type Doc, type BondEnd } from '../../src/model/types';

const end = (node: string): BondEnd => ({ node, anchor: [0, 0.5] });

function twoNodeDoc(): Doc {
  return {
    templates: [
      { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 1 },
      { id: 'b', templateId: 2, x: 5, y: 0, w: 2, h: 1 },
    ],
    bonds: [{ id: 'bond1', type: 'single', from: { node: 'a', anchor: [1, 0] }, to: { node: 'b', anchor: [-1, 0] } }],
    labels: [{ id: 'l1', node: 'a', offset: [1.25, 0], runs: [{ text: 'Pt' }] }],
  };
}

describe('reduce: setBondType and merge', () => {
  it('setBondType sets exactly that type (no cycling) and is a no-op when unchanged', () => {
    const doc = twoNodeDoc();
    expect(reduce(doc, { type: 'setBondType', id: 'bond1', bondType: 'double' }).bonds[0].type).toBe('double');
    expect(reduce(doc, { type: 'setBondType', id: 'bond1', bondType: 'single' })).toBe(doc);
    expect(reduce(doc, { type: 'setBondType', id: 'nope', bondType: 'double' })).toBe(doc);
  });
  it('merging nothing returns the same doc (no empty undo step)', () => {
    const doc = twoNodeDoc();
    expect(reduce(doc, { type: 'merge', merged: { templates: [...doc.templates], bonds: [...doc.bonds], labels: [...doc.labels] } })).toBe(doc);
  });
});

describe('reduce', () => {
  it('connect existing pair (reversed) sets type, no duplicate', () => {
    const doc = twoNodeDoc();
    const next = reduce(doc, { type: 'connect', id: 'new', from: end('b'), to: end('a'), bondType: 'double' });
    expect(next.bonds.length).toBe(1);
    expect(next.bonds[0].id).toBe('bond1');
    expect(next.bonds[0].type).toBe('double');
    expect(next.bonds[0].from.anchor).toEqual([1, 0]);
  });

  it('connect same node is a no-op', () => {
    const doc = twoNodeDoc();
    expect(reduce(doc, { type: 'connect', id: 'x', from: end('a'), to: end('a'), bondType: 'single' })).toBe(doc);
  });

  it('connect new pair adds a bond', () => {
    const doc = { ...twoNodeDoc(), bonds: [] };
    const next = reduce(doc, { type: 'connect', id: 'n', from: end('a'), to: end('b'), bondType: 'triple' });
    expect(next.bonds).toHaveLength(1);
    expect(next.bonds[0]).toMatchObject({ id: 'n', type: 'triple' });
  });

  it('single tool cycles single→double→triple→single', () => {
    let doc = twoNodeDoc();
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      doc = reduce(doc, { type: 'clickBond', id: 'bond1', tool: 'single' });
      seen.push(doc.bonds[0].type);
    }
    expect(seen).toEqual(['double', 'triple', 'single']);
  });

  it('stereo tool on same stereo bond swaps ends', () => {
    let doc = twoNodeDoc();
    doc = reduce(doc, { type: 'clickBond', id: 'bond1', tool: 'singleUp' });
    expect(doc.bonds[0].type).toBe('singleUp');
    const swapped = reduce(doc, { type: 'clickBond', id: 'bond1', tool: 'singleUp' });
    expect(swapped.bonds[0].type).toBe('singleUp');
    expect(swapped.bonds[0].from).toEqual(doc.bonds[0].to);
    expect(swapped.bonds[0].to).toEqual(doc.bonds[0].from);
  });

  it('other tool sets type', () => {
    const next = reduce(twoNodeDoc(), { type: 'clickBond', id: 'bond1', tool: 'aromatic' });
    expect(next.bonds[0].type).toBe('aromatic');
  });

  it('deleting a template cascades bonds and label', () => {
    const next = reduce(twoNodeDoc(), { type: 'deleteItems', templates: ['a'], bonds: [], labels: [] });
    expect(next.templates.map((t) => t.id)).toEqual(['b']);
    expect(next.bonds).toEqual([]);
    expect(next.labels).toEqual([]);
  });

  it('setLabel whitespace deletes label', () => {
    const next = reduce(twoNodeDoc(), { type: 'setLabel', id: 'l1', node: 'a', runs: [{ text: '  \n ' }] });
    expect(next.labels).toEqual([]);
  });

  it('setLabel inserts with default offset and replaces existing', () => {
    const doc = { ...twoNodeDoc(), labels: [] };
    const ins = reduce(doc, { type: 'setLabel', id: 'l9', node: 'b', runs: [{ text: 'X' }] });
    expect(ins.labels).toEqual([{ id: 'l9', node: 'b', offset: [1.25, 0], runs: [{ text: 'X' }] }]);
    const rep = reduce(twoNodeDoc(), { type: 'setLabel', id: 'zz', node: 'a', runs: [{ text: 'Al', sub: true }] });
    expect(rep.labels).toHaveLength(1);
    expect(rep.labels[0].id).toBe('l1');
    expect(rep.labels[0].offset).toEqual([1.25, 0]);
    expect(rep.labels[0].runs).toEqual([{ text: 'Al', sub: true }]);
  });

  it('replaceTemplate keeps bonds and label', () => {
    const next = reduce(twoNodeDoc(), { type: 'replaceTemplate', id: 'a', templateId: 9, w: 3, h: 4 });
    expect(next.templates[0]).toEqual({ id: 'a', templateId: 9, x: 0, y: 0, w: 3, h: 4 });
    expect(next.bonds).toHaveLength(1);
    expect(next.labels).toHaveLength(1);
  });

  it('moveNodes shifts x,y by delta, labels untouched', () => {
    const doc = twoNodeDoc();
    const next = reduce(doc, { type: 'moveNodes', ids: ['a'], delta: [2, -1] });
    expect(next.templates[0]).toMatchObject({ x: 2, y: -1 });
    expect(next.templates[1]).toMatchObject({ x: 5, y: 0 });
    expect(next.labels).toEqual(doc.labels);
  });

  it('moveLabel shifts the offset', () => {
    const next = reduce(twoNodeDoc(), { type: 'moveLabel', id: 'l1', delta: [1, 2] });
    expect(next.labels[0].offset).toEqual([2.25, 2]);
  });

  it('addTemplate adds a node centred at "at"; load replaces doc', () => {
    const next = reduce(EMPTY_DOC, { type: 'addTemplate', id: 'n', templateId: 3, w: 2, h: 1, at: [4, 5] });
    expect(next.templates).toEqual([{ id: 'n', templateId: 3, x: 4, y: 5, w: 2, h: 1 }]);
    const doc = twoNodeDoc();
    expect(reduce(next, { type: 'load', doc })).toBe(doc);
  });

  it('returns same object for no-op actions', () => {
    const doc = twoNodeDoc();
    expect(reduce(doc, { type: 'moveNodes', ids: ['nope'], delta: [1, 1] })).toBe(doc);
    expect(reduce(doc, { type: 'clickBond', id: 'missing', tool: 'double' })).toBe(doc);
  });
});

describe('bond code mapping', () => {
  it('maps codes', () => {
    expect(bondTypeFromV2000(1, 6)).toBe('singleDown');
    expect(bondTypeFromV3000(2, 2)).toBe('doubleCisTrans');
    expect(bondTypeFromV2000(99, 0)).toBe('single');
    expect(bondTypeFromV3000(99, 7)).toBe('single');
    expect(bondTypeFromV3000(9, 0)).toBe('dative');
    expect(bondTypeFromV2000(9, 0)).toBe('single');
  });
});
