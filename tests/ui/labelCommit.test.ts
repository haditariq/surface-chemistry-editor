import { describe, it, expect } from 'vitest';
import { labelCommitAction } from '../../src/ui/labelCommit';
import { reduce as editorReducer } from '../../src/model/reducer';
import { writeMolfile } from '../../src/io/molfileWriter';
import type { Doc, Label } from '../../src/model/types';

const existing: Label = { id: 'l1', node: 'a', offset: [1.9, 0], runs: [{ text: 'Al' }, { text: '2', sub: true }], key: 'k1' };

describe('labelCommitAction', () => {
  it('returns null when runs are unchanged (after normalisation)', () => {
    expect(labelCommitAction(existing, [{ text: 'A' }, { text: 'l' }, { text: '2', sub: true }], 'a')).toBeNull();
  });
  it('returns setLabel reusing the existing id when changed', () => {
    const runs = [{ text: 'Al2O3' }];
    expect(labelCommitAction(existing, runs, 'a')).toEqual({ type: 'setLabel', id: 'l1', node: 'a', runs });
  });
  it('returns deleteItems for the existing label when text is empty', () => {
    expect(labelCommitAction(existing, [], 'a')).toEqual({ type: 'deleteItems', templates: [], bonds: [], labels: ['l1'] });
    expect(labelCommitAction(existing, [{ text: '  ' }], 'a')).toEqual({ type: 'deleteItems', templates: [], bonds: [], labels: ['l1'] });
  });
  it('returns null for empty text with no existing label', () => {
    expect(labelCommitAction(undefined, [], 'a')).toBeNull();
  });
  it('creates a new label with a fresh lbl id', () => {
    const a = labelCommitAction(undefined, [{ text: 'X' }], 'a');
    expect(a).toMatchObject({ type: 'setLabel', node: 'a', runs: [{ text: 'X' }] });
    expect((a as { id: string }).id).toMatch(/^lbl/);
  });
  it('keeps existing offset and key through the reducer; new label gets default offset', () => {
    const doc: Doc = { templates: [{ id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 1 }], bonds: [], labels: [existing] };
    const next = editorReducer(doc, labelCommitAction(existing, [{ text: 'Q' }], 'a')!);
    expect(next.labels[0]).toMatchObject({ id: 'l1', offset: [1.9, 0], key: 'k1' });
    const fresh = editorReducer({ ...doc, labels: [] }, labelCommitAction(undefined, [{ text: 'Q' }], 'a')!);
    expect(fresh.labels[0].offset).toEqual([1.25, 0]);
  });
});

describe('molfile subscript', () => {
  it('writes SUBSCRIPT style for subscript runs', () => {
    const doc: Doc = {
      templates: [{ id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 1 }], bonds: [],
      labels: [{ id: 'l', node: 'a', offset: [1.25, 0], runs: [{ text: 'Al' }, { text: '2', sub: true }, { text: 'O' }] }],
    };
    expect(writeMolfile(doc)).toContain('"style":"SUBSCRIPT"');
  });
});
