import { useEffect, useRef, useState } from 'react';
import type { Catalog, Category, Shape } from '../catalog/catalog';
import { filterTabs } from '../catalog/filter';

const STORAGE_KEY = 'ssc.panelOpen';

export function readPanelOpen(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) !== '0'; } catch { return true; }
}
function savePanelOpen(open: boolean) {
  try { localStorage.setItem(STORAGE_KEY, open ? '1' : '0'); } catch { /* storage unavailable: not remembered */ }
}

/** Pixels the pointer must move before a press on a thumbnail becomes a drag instead of a click. */
const DRAG_PX = 4;

export interface ShapePanelProps {
  catalog: Catalog | null;
  /** px per world unit, so the drag ghost has the size the shape will have */
  scale: number;
  /** Drop on the canvas: client coordinates of the pointer, or null when released elsewhere. */
  onDrop(shape: Shape, clientX: number, clientY: number): void;
  onClick(shape: Shape): void;
  /** Whether a client point is over the canvas */
  overCanvas(clientX: number, clientY: number): boolean;
}

export function ShapePanel({ catalog, scale, onDrop, onClick, overCanvas }: ShapePanelProps) {
  const [open, setOpen] = useState(readPanelOpen);
  const [category, setCategory] = useState<Category>('basic');
  const [query, setQuery] = useState('');
  const [openTabs, setOpenTabs] = useState<Set<number> | null>(null);
  const [drag, setDrag] = useState<{ shape: Shape; x: number; y: number } | null>(null);
  const dragRef = useRef<{ shape: Shape; startX: number; startY: number; active: boolean } | null>(null);
  const propsRef = useRef({ onDrop, onClick, overCanvas });
  propsRef.current = { onDrop, onClick, overCanvas };

  const toggle = () => setOpen((o) => { savePanelOpen(!o); return !o; });
  const filtering = query.trim() !== '';
  const tabs = filterTabs(catalog ? catalog.tabs[category] : [], query);
  // null = untouched: show the first section so the panel is not a column of closed headers.
  const isOpen = (id: number, i: number) => filtering || (openTabs === null ? i === 0 : openTabs.has(id));
  const toggleTab = (id: number) => setOpenTabs((cur) => {
    const base = new Set(cur ?? (tabs[0] ? [tabs[0].id] : []));
    if (base.has(id)) base.delete(id); else base.add(id);
    return base;
  });

  const press = (e: React.PointerEvent, shape: Shape) => {
    if (e.button !== 0) return;
    // A pointer press focuses the thumbnail; release it afterwards so Space pans the canvas right away.
    const pressed = e.currentTarget as HTMLElement;
    dragRef.current = { shape, startX: e.clientX, startY: e.clientY, active: false };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.active && Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) < DRAG_PX) return;
      d.active = true;
      setDrag({ shape: d.shape, x: ev.clientX, y: ev.clientY });
    };
    const end = (ev: PointerEvent, cancelled: boolean) => {
      const d = dragRef.current;
      dragRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      setDrag(null);
      pressed.blur();
      if (!d || cancelled) return;
      if (!d.active) propsRef.current.onClick(d.shape);
      else if (propsRef.current.overCanvas(ev.clientX, ev.clientY)) propsRef.current.onDrop(d.shape, ev.clientX, ev.clientY);
    };
    const up = (ev: PointerEvent) => end(ev, false);
    const cancel = (ev: PointerEvent) => end(ev, true);
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); end(new PointerEvent('pointerup'), true); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
  };

  useEffect(() => () => { dragRef.current = null; }, []);

  if (!open) {
    return (
      <div className="ssc-panel collapsed" data-testid="shape-panel">
        <button type="button" className="ssc-panel-toggle" title="Show shapes" aria-label="Show shapes" data-testid="panel-toggle" onClick={toggle}>
          <i className="fa fa-angle-double-right" aria-hidden="true" />
        </button>
        <span className="ssc-panel-vertical">Shapes</span>
      </div>
    );
  }
  return (
    <div className="ssc-panel" data-testid="shape-panel">
      <div className="ssc-panel-head">
        <h2 className="ssc-panel-title">Shapes</h2>
        <button type="button" className="ssc-panel-toggle" title="Hide shapes" aria-label="Hide shapes" data-testid="panel-toggle" onClick={toggle}>
          <i className="fa fa-angle-double-left" aria-hidden="true" />
        </button>
      </div>
      <div className="ssc-panel-tabs" role="tablist">
        {(['basic', 'semantic'] as Category[]).map((c) => (
          <button key={c} type="button" role="tab" aria-selected={category === c} className={`ssc-ptab${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>
            {c === 'basic' ? 'Basic' : 'Semantic'}
          </button>
        ))}
      </div>
      <label className="ssc-search">
        <i className="fa fa-search" aria-hidden="true" />
        <input className="ssc-panel-filter" type="search" placeholder="Filter shapes" aria-label="Filter shapes"
          data-testid="panel-filter" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="ssc-panel-body">
        {!catalog && <p className="ssc-panel-note">Loading shapes…</p>}
        {catalog && tabs.length === 0 && <p className="ssc-panel-note">No shapes match.</p>}
        {tabs.map((tab, i) => (
          <section key={tab.id}>
            <button type="button" className="ssc-acc-head" aria-expanded={isOpen(tab.id, i)} onClick={() => toggleTab(tab.id)}>
              <i className={`fa fa-angle-${isOpen(tab.id, i) ? 'down' : 'right'}`} aria-hidden="true" /> {tab.label}
            </button>
            {isOpen(tab.id, i) && tab.groups.map((g) => (
              <div key={g.id} className="ssc-acc-group">
                {tab.groups.length > 1 && <div className="ssc-acc-group-label" title={g.description}>{g.label}</div>}
                <div className="ssc-thumbs">
                  {g.shapes.map((s) => (
                    <button key={s.templateId} type="button" className="ssc-thumb" data-testid={`thumb-${s.templateId}`}
                      title={`${g.label} ${s.iconName}`} onPointerDown={(e) => press(e, s)} onKeyDown={(e) => { if (e.key === 'Enter') onClick(s); }} onDragStart={(e) => e.preventDefault()}>
                      <img src={s.url} alt={s.iconName} width={44} height={44} draggable={false} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
      {drag && (
        <img className="ssc-drag-ghost" data-testid="drag-ghost" src={drag.shape.url} alt=""
          style={{ left: drag.x - (drag.shape.w * scale) / 2, top: drag.y - (drag.shape.h * scale) / 2, width: drag.shape.w * scale, height: drag.shape.h * scale }} />
      )}
    </div>
  );
}
