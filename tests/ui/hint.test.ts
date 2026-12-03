import { describe, expect, it } from 'vitest';
import { hintText } from '../../src/ui/hint';
import type { HintState } from '../../src/ui/hint';

const base: HintState = { tool: { kind: 'select' }, hover: null, docEmpty: false, editingLabel: false, bondDragging: false, textMiss: false };
const h = (o: Partial<HintState>) => hintText({ ...base, ...o });

describe('hintText', () => {
  it('select on an empty canvas points at the panel', () => {
    expect(h({ docEmpty: true })).toBe('Drag a shape from the left panel onto the canvas, or click it to add.');
  });
  it('select with content', () => {
    expect(h({})).toBe('Drag shapes or labels to move · Double-click a shape to label it · Right-click for more · Shift-click to multi-select');
  });
  it('select hovering a shape', () => {
    expect(h({ hover: { kind: 'node', id: 'a' } })).toBe('Drag to move · Double-click to edit label · Alt+double-click to replace');
  });
  it('bond tool names the bond type', () => {
    expect(h({ tool: { kind: 'bond', bondType: 'double' } }))
      .toBe('Bond (Double Bond): drag between shapes, or from a shape to an atom · Click a bond to change its type · Esc to finish');
  });
  it('dragging a bond', () => {
    expect(h({ tool: { kind: 'bond', bondType: 'single' }, bondDragging: true })).toBe('Release over a shape or an atom to connect');
  });
  it('label editor wins over everything', () => {
    expect(h({ editingLabel: true, bondDragging: true, docEmpty: true })).toBe('Enter to save · Esc to cancel · Ctrl+B/I/U · Ctrl+, sub · Ctrl+. sup');
  });
  it('text tool, and the empty-click message', () => {
    expect(h({ tool: { kind: 'text' } })).toBe('Text: click a shape to add or edit its label · Esc to finish');
    expect(h({ tool: { kind: 'text' }, textMiss: true })).toBe('Labels belong to a shape — click a shape to label it');
  });
});
