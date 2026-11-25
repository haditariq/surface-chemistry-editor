import type { Doc } from './types';

export interface History { past: Doc[]; present: Doc; future: Doc[] }

export function createHistory(doc: Doc): History {
  return { past: [], present: doc, future: [] };
}

export function commit(h: History, next: Doc): History {
  if (next === h.present) return h;
  return { past: [...h.past, h.present], present: next, future: [] };
}

export function undo(h: History): History {
  if (h.past.length === 0) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  if (h.future.length === 0) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}
