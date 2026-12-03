import type { Hover } from '../canvas/gestures';
import { bondInfo } from '../model/bondTypes';
import type { Tool } from './editorState';

export interface HintState {
  tool: Tool;
  hover: Hover | null;
  docEmpty: boolean;
  editingLabel: boolean;
  bondDragging: boolean;
  /** the Text tool was clicked on empty canvas */
  textMiss: boolean;
}

/** One-line hint for the bar at the bottom; the most specific state wins. */
export function hintText(s: HintState): string {
  if (s.editingLabel) return 'Enter to save · Esc to cancel · Ctrl+B/I/U · Ctrl+, sub · Ctrl+. sup';
  if (s.bondDragging) return 'Release over a shape or an atom to connect';
  if (s.tool.kind === 'text') {
    return s.textMiss
      ? 'Labels belong to a shape — click a shape to label it'
      : 'Text: click a shape to add or edit its label · Esc to finish';
  }
  if (s.tool.kind === 'bond') {
    return `Bond (${bondInfo(s.tool.bondType).title}): drag between shapes, or from a shape to an atom · Click a bond to change its type · Esc to finish`;
  }
  if (s.hover && (s.hover.kind === 'node')) return 'Drag to move · Double-click to edit label · Alt+double-click to replace';
  if (s.docEmpty) return 'Drag a shape from the left panel onto the canvas, or click it to add.';
  return 'Drag shapes or labels to move · Double-click a shape to label it · Right-click for more · Shift-click to multi-select';
}
