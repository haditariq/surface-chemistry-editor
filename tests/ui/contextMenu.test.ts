import { describe, expect, it } from 'vitest';
import { menuItems, resetPositionAction } from '../../src/ui/contextMenu';
import { BOND_TYPES } from '../../src/model/bondTypes';

const ids = (k: Parameters<typeof menuItems>[0]) => menuItems(k).map((i) => i.id);

describe('menuItems', () => {
  it('shape', () => {
    expect(ids('node')).toEqual(['editLabel', 'replace', 'resetSize', 'delete']);
    expect(menuItems('node').map((i) => i.label)).toEqual(['Edit label', 'Replace shape…', 'Reset size', 'Delete']);
  });
  it('label', () => {
    expect(menuItems('label').map((i) => i.label)).toEqual(['Edit label', 'Reset position', 'Delete label']);
  });
  it('bond lists every bond type with an icon type, then Delete', () => {
    const items = menuItems('bond');
    expect(items.slice(0, -1).map((i) => i.bondType)).toEqual(BOND_TYPES.map((b) => b.type));
    expect(items.find((i) => i.bondType === 'double')!.id).toBe('bond:double');
    expect(items[items.length - 1].id).toBe('delete');
  });
  it('a locked molecule offers Delete only', () => {
    expect(ids('molecule')).toEqual(['delete']);
  });
  it('empty canvas has only paste-free items', () => {
    expect(menuItems('empty').map((i) => i.label)).toEqual(['Select all', 'Fit', 'Open…', 'Save…']);
    expect(menuItems('empty').map((i) => i.shortcut)).toEqual(['Ctrl+A', 'F', 'Ctrl+O', 'Ctrl+S']);
  });
});

describe('resetPositionAction', () => {
  const node = { id: 'n', templateId: 1, x: 0, y: 0, w: 2, h: 2 };
  it('moves a dragged label back to the default offset', () => {
    const label = { id: 'l', node: 'n', offset: [3, 1] as [number, number], runs: [{ text: 'Pt' }] };
    expect(resetPositionAction(label, node)).toEqual({ type: 'moveLabel', id: 'l', delta: [1.25 - 3, -1] });
  });
  it('returns null when the label is already at the default offset (no no-op history entry)', () => {
    const label = { id: 'l', node: 'n', offset: [1.25, 0] as [number, number], runs: [{ text: 'Pt' }] };
    expect(resetPositionAction(label, node)).toBeNull();
  });
});
