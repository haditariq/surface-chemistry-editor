import { describe, expect, it } from 'vitest';
import { editorReducer, initialEditorState } from '../../src/ui/editorState';
import type { EditorState } from '../../src/ui/editorState';

const add = (s: EditorState, id: string, x: number): EditorState =>
  editorReducer(s, { type: 'doc', action: { type: 'addTemplate', id, templateId: 1, w: 1, h: 1, at: [x, 0] } });

describe('selection across undo/redo', () => {
  it('keeps selected ids that still exist and drops the rest', () => {
    let s = initialEditorState();
    s = add(s, 'a', 0);
    s = add(s, 'b', 3);
    s = editorReducer(s, { type: 'setSelection', selection: { nodes: ['a', 'b'], bonds: [], labels: [], molecules: [] } });
    s = editorReducer(s, { type: 'undo' }); // b disappears
    expect(s.selection.nodes).toEqual(['a']);
    s = editorReducer(s, { type: 'redo' });
    expect(s.selection.nodes).toEqual(['a']);
  });
  it('keeps the whole selection when undo does not remove it', () => {
    let s = initialEditorState();
    s = add(s, 'a', 0);
    s = editorReducer(s, { type: 'doc', action: { type: 'moveNodes', ids: ['a'], delta: [1, 0] } });
    s = editorReducer(s, { type: 'setSelection', selection: { nodes: ['a'], bonds: [], labels: [], molecules: [] } });
    s = editorReducer(s, { type: 'undo' });
    expect(s.selection.nodes).toEqual(['a']);
  });
});

describe('clear canvas', () => {
  const full = (): EditorState => {
    let s = initialEditorState();
    s = add(s, 'a', 0);
    s = add(s, 'b', 3);
    s = editorReducer(s, { type: 'doc', action: { type: 'connect', id: 'ab', from: { node: 'a', anchor: [0, 0] }, to: { node: 'b', anchor: [0, 0] }, bondType: 'single' } });
    return editorReducer(s, { type: 'setSelection', selection: { nodes: ['a'], bonds: [], labels: [], molecules: [] } });
  };
  it('removes everything and clears the selection', () => {
    const s = editorReducer(full(), { type: 'clear' });
    expect(s.history.present).toEqual({ templates: [], bonds: [], labels: [] });
    expect(s.selection).toEqual({ nodes: [], bonds: [], labels: [], molecules: [] });
  });
  it('is one undo step', () => {
    const before = full();
    const s = editorReducer(editorReducer(before, { type: 'clear' }), { type: 'undo' });
    expect(s.history.present).toBe(before.history.present);
  });
  it('adds no undo step when the canvas is already empty', () => {
    const s = initialEditorState();
    expect(editorReducer(s, { type: 'clear' })).toBe(s);
  });
});
