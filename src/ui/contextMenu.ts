import { BOND_TYPES } from '../model/bondTypes';
import type { Action } from '../model/reducer';
import { defaultLabelOffset } from '../model/types';
import type { BondType, Label, TemplateNode } from '../model/types';

export type MenuKind = 'node' | 'label' | 'bond' | 'molecule' | 'empty';

export interface MenuItem {
  id: string;
  label: string;
  shortcut?: string;
  /** bond items show this bond's icon */
  bondType?: BondType;
  danger?: boolean;
}

/** Items per right-click target. The empty-canvas menu is paste-free. */
export function menuItems(kind: MenuKind): MenuItem[] {
  switch (kind) {
    case 'node': return [
      { id: 'editLabel', label: 'Edit label' },
      { id: 'replace', label: 'Replace shape…' },
      { id: 'resetSize', label: 'Reset size' },
      { id: 'delete', label: 'Delete', shortcut: 'Del', danger: true },
    ];
    case 'label': return [
      { id: 'editLabel', label: 'Edit label' },
      { id: 'resetPosition', label: 'Reset position' },
      { id: 'delete', label: 'Delete label', shortcut: 'Del', danger: true },
    ];
    case 'bond': return [
      ...BOND_TYPES.map((b) => ({ id: `bond:${b.type}`, label: b.title, bondType: b.type, shortcut: b.shortcut })),
      { id: 'delete', label: 'Delete', shortcut: 'Del', danger: true },
    ];
    // A locked molecule is edited in Ketcher; here it can only be moved or deleted.
    case 'molecule': return [{ id: 'delete', label: 'Delete', shortcut: 'Del', danger: true }];
    case 'empty': return [
      { id: 'selectAll', label: 'Select all', shortcut: 'Ctrl+A' },
      { id: 'fit', label: 'Fit', shortcut: 'F' },
      { id: 'open', label: 'Open…', shortcut: 'Ctrl+O' },
      { id: 'save', label: 'Save…', shortcut: 'Ctrl+S' },
    ];
  }
}

/** "Reset position": moves the label back to its default offset; null when it is already there (no no-op history entry). */
export function resetPositionAction(label: Label, node: TemplateNode): Action | null {
  const def = defaultLabelOffset(node);
  const delta: [number, number] = [def[0] - label.offset[0], def[1] - label.offset[1]];
  if (delta[0] === 0 && delta[1] === 0) return null;
  return { type: 'moveLabel', id: label.id, delta };
}
