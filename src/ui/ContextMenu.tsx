import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BondIcon } from './BondIcon';
import type { MenuItem } from './contextMenu';

/** Theme-styled right-click menu. Closes on Esc, on a click away, or when an item is chosen. */
export function ContextMenu({ items, at, current, onPick, onClose }: {
  items: MenuItem[];
  /** viewport coordinates of the right-click */
  at: [number, number];
  /** id of the item to mark as active (the bond's current type) */
  current?: string;
  onPick(id: string): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<[number, number]>(at);

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos([Math.max(0, Math.min(at[0], window.innerWidth - r.width - 4)), Math.max(0, Math.min(at[1], window.innerHeight - r.height - 4))]);
  }, [at]);

  useEffect(() => {
    // Capture + stopPropagation: Esc closes only the menu, it must not also reset the tool.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onClose(); } };
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('wheel', onClose, { passive: true });
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('wheel', onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="ssc-context-menu" role="menu" data-testid="context-menu" style={{ left: pos[0], top: pos[1] }}
      onContextMenu={(e) => e.preventDefault()}>
      {items.map((it) => (
        <button key={it.id} type="button" role="menuitem" data-testid={`menu-${it.id}`}
          className={`ssc-menu-item${it.danger ? ' danger' : ''}${current === it.id ? ' active' : ''}`}
          onClick={() => onPick(it.id)}>
          {it.bondType && <BondIcon type={it.bondType} />}
          <span className="ssc-menu-label">{it.label}</span>
          {it.shortcut && <span className="ssc-menu-key">{it.shortcut}</span>}
        </button>
      ))}
    </div>
  );
}
