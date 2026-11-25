import { describe, it, expect } from 'vitest';
import { createHistory, commit, undo, redo } from '../../src/model/history';
import { reduce } from '../../src/model/reducer';
import type { Doc } from '../../src/model/types';

const doc: Doc = {
  templates: [
    { id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 1 },
    { id: 'b', templateId: 2, x: 5, y: 0, w: 2, h: 1 },
  ],
  bonds: [{ id: 'k', type: 'double', from: { node: 'a', anchor: [1, 0] }, to: { node: 'b', anchor: [-1, 0] } }],
  labels: [{ id: 'l', node: 'a', offset: [1.25, 0], runs: [{ text: 'Pt', sub: true }] }],
};
const original = structuredClone(doc);
const deleted = (d: Doc) => reduce(d, { type: 'deleteItems', templates: ['a'], bonds: [], labels: [] });

describe('history', () => {
  it('undo restores cascade-deleted bonds and label', () => {
    let h = createHistory(doc);
    h = commit(h, deleted(doc));
    expect(h.present.bonds).toEqual([]);
    h = undo(h);
    expect(h.present).toEqual(original);
  });

  it('redo after undo', () => {
    let h = commit(createHistory(doc), deleted(doc));
    const after = h.present;
    h = redo(undo(h));
    expect(h.present).toEqual(after);
    expect(h.future).toEqual([]);
  });

  it('commit after undo clears future', () => {
    let h = undo(commit(createHistory(doc), deleted(doc)));
    expect(h.future).toHaveLength(1);
    h = commit(h, reduce(h.present, { type: 'moveNodes', ids: ['b'], delta: [1, 0] }));
    expect(h.future).toEqual([]);
  });

  it('commit with identical doc is a no-op', () => {
    const h = createHistory(doc);
    expect(commit(h, h.present)).toBe(h);
  });

  it('undo/redo at the ends are no-ops', () => {
    const h = createHistory(doc);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });
});
