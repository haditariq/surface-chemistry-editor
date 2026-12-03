import type { BondType } from './types';

export interface BondTypeInfo {
  type: BondType;
  title: string;
  shortcut?: '0' | '1' | '2' | '3' | '4';
  v2000: { type: number; stereo: number };
  v3000: { type: number; cfg: number };
  needsV3000: boolean;
}

// n/a in V2000: kept as 0/0 and never written; needsV3000 guards it.
const NA = { type: 0, stereo: 0 };

export const BOND_TYPES: BondTypeInfo[] = [
  { type: 'single', title: 'Single Bond', shortcut: '1', v2000: { type: 1, stereo: 0 }, v3000: { type: 1, cfg: 0 }, needsV3000: false },
  { type: 'double', title: 'Double Bond', shortcut: '2', v2000: { type: 2, stereo: 0 }, v3000: { type: 2, cfg: 0 }, needsV3000: false },
  { type: 'triple', title: 'Triple Bond', shortcut: '3', v2000: { type: 3, stereo: 0 }, v3000: { type: 3, cfg: 0 }, needsV3000: false },
  { type: 'singleUp', title: 'Single Up Bond', v2000: { type: 1, stereo: 1 }, v3000: { type: 1, cfg: 1 }, needsV3000: false },
  { type: 'singleDown', title: 'Single Down Bond', v2000: { type: 1, stereo: 6 }, v3000: { type: 1, cfg: 3 }, needsV3000: false },
  { type: 'singleUpDown', title: 'Single Up/Down Bond', v2000: { type: 1, stereo: 4 }, v3000: { type: 1, cfg: 2 }, needsV3000: false },
  { type: 'doubleCisTrans', title: 'Double Cis/Trans Bond', v2000: { type: 2, stereo: 3 }, v3000: { type: 2, cfg: 2 }, needsV3000: false },
  { type: 'any', title: 'Any Bond', shortcut: '0', v2000: { type: 8, stereo: 0 }, v3000: { type: 8, cfg: 0 }, needsV3000: false },
  { type: 'aromatic', title: 'Aromatic Bond', shortcut: '4', v2000: { type: 4, stereo: 0 }, v3000: { type: 4, cfg: 0 }, needsV3000: false },
  { type: 'singleDouble', title: 'Single/Double Bond', v2000: { type: 5, stereo: 0 }, v3000: { type: 5, cfg: 0 }, needsV3000: false },
  { type: 'singleAromatic', title: 'Single/Aromatic Bond', v2000: { type: 6, stereo: 0 }, v3000: { type: 6, cfg: 0 }, needsV3000: false },
  { type: 'doubleAromatic', title: 'Double/Aromatic Bond', v2000: { type: 7, stereo: 0 }, v3000: { type: 7, cfg: 0 }, needsV3000: false },
  { type: 'dative', title: 'Dative Bond', v2000: NA, v3000: { type: 9, cfg: 0 }, needsV3000: true },
  { type: 'hydrogen', title: 'Hydrogen Bond', v2000: NA, v3000: { type: 10, cfg: 0 }, needsV3000: true },
];

export function bondInfo(t: BondType): BondTypeInfo {
  return BOND_TYPES.find((b) => b.type === t)!;
}

export function bondTypeFromV2000(type: number, stereo: number): BondType | null {
  const hit = BOND_TYPES.find((b) => (b.needsV3000
    ? b.v3000.type === type && stereo === 0
    : b.v2000.type === type && b.v2000.stereo === stereo));
  return hit ? hit.type : null;
}

export function bondTypeFromV3000(type: number, cfg: number): BondType | null {
  const hit = BOND_TYPES.find((b) => b.v3000.type === type && b.v3000.cfg === cfg);
  return hit ? hit.type : null;
}
