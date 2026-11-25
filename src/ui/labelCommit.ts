import { normalizeRuns, runsToPlainText } from '../io/richText';
import { newId } from '../model/ids';
import type { Action } from '../model/reducer';
import type { Label, TextRun } from '../model/types';

/** Decides what committing the editor should dispatch; null = nothing (no-op undo steps are avoided). */
export function labelCommitAction(existing: Label | undefined, runs: TextRun[], node: string): Action | null {
  const next = normalizeRuns(runs);
  if (runsToPlainText(next).trim() === '') {
    return existing ? { type: 'deleteItems', templates: [], bonds: [], labels: [existing.id] } : null;
  }
  if (existing && JSON.stringify(normalizeRuns(existing.runs)) === JSON.stringify(next)) return null;
  // setLabel in the reducer keeps the existing offset and key.
  return { type: 'setLabel', id: existing?.id ?? newId('lbl'), node, runs: next };
}
