import { BOND_TYPES } from '../model/bondTypes';
import type { BondType } from '../model/types';
import { BondIcon } from './BondIcon';

export function bondMenuLabel(b: { title: string; shortcut?: string }): string {
  return b.shortcut ? `${b.title} (${b.shortcut})` : b.title;
}

export function BondMenu({ current, onPick }: { current: BondType | null; onPick(t: BondType): void }) {
  return (
    <div className="ssc-bond-menu" role="menu" data-testid="bond-menu">
      {BOND_TYPES.map((b) => (
        <button
          key={b.type}
          type="button"
          role="menuitem"
          className={`ssc-bond-item${current === b.type ? ' active' : ''}`}
          title={bondMenuLabel(b)}
          onClick={() => onPick(b.type)}
        >
          <BondIcon type={b.type} />
          <span>{bondMenuLabel(b)}</span>
        </button>
      ))}
    </div>
  );
}
