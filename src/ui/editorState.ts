import { createContext, useContext } from 'react';
import type { Action } from '../model/reducer';
import { reduce } from '../model/reducer';
import type { History } from '../model/history';
import { commit, createHistory, redo, undo } from '../model/history';
import type { BondType, Doc, Selection } from '../model/types';
import { EMPTY_DOC, EMPTY_SELECTION, isDocEmpty } from '../model/types';

export type Tool = { kind: 'select' } | { kind: 'bond'; bondType: BondType } | { kind: 'text' };

export interface EditorState { history: History; tool: Tool; selection: Selection }

export type EditorAction =
  | { type: 'doc'; action: Action }
  | { type: 'reset'; doc: Doc }
  | { type: 'setTool'; tool: Tool }
  | { type: 'setSelection'; selection: Selection }
  /** Empties the canvas in one undo step, as Ketcher's Clear canvas does. */
  | { type: 'clear' }
  | { type: 'undo' }
  | { type: 'redo' };

export function initialEditorState(): EditorState {
  return { history: createHistory(EMPTY_DOC), tool: { kind: 'select' }, selection: EMPTY_SELECTION };
}

function keepExisting(s: Selection, doc: Doc): Selection {
  const has = (list: Array<{ id: string }>) => new Set(list.map((x) => x.id));
  const nodes = has(doc.templates); const bonds = has(doc.bonds); const labels = has(doc.labels); const molecules = has(doc.molecules ?? []);
  const next = {
    nodes: s.nodes.filter((i) => nodes.has(i)), bonds: s.bonds.filter((i) => bonds.has(i)), labels: s.labels.filter((i) => labels.has(i)),
    molecules: s.molecules.filter((i) => molecules.has(i)),
  };
  return next.nodes.length === s.nodes.length && next.bonds.length === s.bonds.length && next.labels.length === s.labels.length
    && next.molecules.length === s.molecules.length ? s : next;
}

export function editorReducer(state: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case 'doc': {
      const history = commit(state.history, reduce(state.history.present, a.action));
      const resets = a.action.type === 'deleteItems' || a.action.type === 'load';
      return { ...state, history, selection: resets ? EMPTY_SELECTION : state.selection };
    }
    // A freshly loaded drawing (host setMolecule) starts a new undo history.
    case 'reset': return { ...state, history: createHistory(a.doc), selection: EMPTY_SELECTION };
    case 'clear':
      if (isDocEmpty(state.history.present)) return state;
      return { ...state, history: commit(state.history, EMPTY_DOC), selection: EMPTY_SELECTION };
    case 'setTool': return { ...state, tool: a.tool };
    case 'setSelection': return { ...state, selection: a.selection };
    // Undo/redo can remove selected items, so the selection keeps only the ids that still exist.
    case 'undo': { const history = undo(state.history); return { ...state, history, selection: keepExisting(state.selection, history.present) }; }
    case 'redo': { const history = redo(state.history); return { ...state, history, selection: keepExisting(state.selection, history.present) }; }
  }
}

export interface EditorApi {
  state: EditorState;
  dispatch(a: Action): void;
  setTool(t: Tool): void;
  setSelection(s: Selection): void;
  undo(): void;
  redo(): void;
  /** Clear canvas: removes everything, undoable. */
  clear(): void;
}

export const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('useEditor must be used inside <App>');
  return ctx;
}
