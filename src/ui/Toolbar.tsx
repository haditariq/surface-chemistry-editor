import { useEffect, useRef, useState } from 'react';
import type { BondType } from '../model/types';
import { BondIcon } from './BondIcon';
import { BondMenu } from './BondMenu';
import type { Tool } from './editorState';
import { useEditor } from './editorState';

const SINGLE_CYCLE: BondType[] = ['single', 'singleUp', 'singleDown', 'singleUpDown'];
const DOUBLE_CYCLE: BondType[] = ['double', 'doubleCisTrans'];
const bond = (bondType: BondType): Tool => ({ kind: 'bond', bondType });

function next(cycle: BondType[], current: Tool): Tool {
  const i = current.kind === 'bond' ? cycle.indexOf(current.bondType) : -1;
  return bond(cycle[(i + 1) % cycle.length]);
}

/** Pure mapping from a bond-shortcut key to the tool it selects; null when the key is not a bond shortcut. */
export function keyToToolChange(key: string, current: Tool, lastBond: BondType = 'single'): Tool | null {
  switch (key.toLowerCase()) {
    case 'b': return current.kind === 'bond' ? current : bond(lastBond);
    case 't': return { kind: 'text' };
    case '0': return bond('any');
    case '1': return next(SINGLE_CYCLE, current);
    case '2': return next(DOUBLE_CYCLE, current);
    case '3': return bond('triple');
    case '4': return bond('aromatic');
    default: return null;
  }
}

export interface ToolbarProps {
  onSave(): void;
  onOpen(): void;
  onZoomIn(): void;
  onZoomOut(): void;
  onFit(): void;
}

export function Toolbar({ onSave, onOpen, onZoomIn, onZoomOut, onFit }: ToolbarProps) {
  const { state, setTool, undo, redo, dispatch } = useEditor();
  const [bondOpen, setBondOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const { tool, history, selection } = state;
  const lastBond = useRef<BondType>('single');
  if (tool.kind === 'bond') lastBond.current = tool.bondType;

  useEffect(() => {
    if (!bondOpen) return;
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setBondOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [bondOpen]);

  const hasSelection = selection.nodes.length + selection.bonds.length + selection.labels.length > 0;
  const cls = (active = false, extra = '') => `ssc-tb-btn${active ? ' active' : ''}${extra ? ` ${extra}` : ''}`;
  // After a pointer click (detail > 0) focus leaves the button, so Space pans the canvas right away.
  // Keyboard activation (detail 0) keeps focus for keyboard users.
  const releaseFocus = (e: React.MouseEvent) => {
    if (e.detail > 0 && document.activeElement instanceof HTMLElement && e.currentTarget.contains(document.activeElement)) document.activeElement.blur();
  };

  return (
    <div className="ssc-toolbar" role="toolbar" aria-label="Editor tools" onClick={releaseFocus}>
      <div className="ssc-tb-group" role="group" aria-label="Tools">
        <button type="button" className={cls(tool.kind === 'select')} aria-pressed={tool.kind === 'select'} title="Select (Esc)" onClick={() => setTool({ kind: 'select' })}>
          <i className="fa fa-mouse-pointer" aria-hidden="true" /> Select
        </button>
        <button type="button" className={cls(tool.kind === 'text')} aria-pressed={tool.kind === 'text'} title="Text (T): click a shape to add or edit its label" onClick={() => setTool({ kind: 'text' })}>
          <i className="fa fa-font" aria-hidden="true" /> Text
        </button>
        <div ref={wrap} className="ssc-tb-anchor">
          <button type="button" className={cls(tool.kind === 'bond')} aria-pressed={tool.kind === 'bond'} aria-haspopup="menu" aria-expanded={bondOpen} title="Bond (B)" onClick={() => setBondOpen((o) => !o)}>
            <BondIcon type={lastBond.current} /> Bond <i className="fa fa-angle-down ssc-caret" aria-hidden="true" />
          </button>
          {bondOpen && (
            <BondMenu
              current={tool.kind === 'bond' ? tool.bondType : null}
              onPick={(t) => { setTool(bond(t)); setBondOpen(false); }}
            />
          )}
        </div>
      </div>
      <div className="ssc-tb-group" role="group" aria-label="Edit">
        <button type="button" className={cls()} title="Undo (Ctrl+Z)" aria-label="Undo" disabled={history.past.length === 0} onClick={undo}><i className="fa fa-undo" aria-hidden="true" /></button>
        <button type="button" className={cls()} title="Redo (Ctrl+Y)" aria-label="Redo" disabled={history.future.length === 0} onClick={redo}><i className="fa fa-repeat" aria-hidden="true" /></button>
        <button
          type="button" className={cls()} title="Delete (Del)" aria-label="Delete" disabled={!hasSelection}
          onClick={() => dispatch({ type: 'deleteItems', templates: selection.nodes, bonds: selection.bonds, labels: selection.labels })}
        ><i className="fa fa-trash-o" aria-hidden="true" /></button>
      </div>
      <div className="ssc-tb-group" role="group" aria-label="View">
        <button type="button" className={cls()} title="Zoom out (−)" aria-label="Zoom out" onClick={onZoomOut}><i className="fa fa-search-minus" aria-hidden="true" /></button>
        <button type="button" className={cls()} title="Zoom in (+)" aria-label="Zoom in" onClick={onZoomIn}><i className="fa fa-search-plus" aria-hidden="true" /></button>
        <button type="button" className={cls()} title="Fit (F)" onClick={onFit}><i className="fa fa-arrows-alt" aria-hidden="true" /> Fit</button>
      </div>
      <span className="ssc-spacer" />
      <div className="ssc-tb-file" role="group" aria-label="File">
        <button type="button" className={cls(false, 'ssc-tb-ghost')} title="Open (Ctrl+O)" onClick={onOpen}><i className="fa fa-folder-open-o" aria-hidden="true" /> Open</button>
        <button type="button" className={cls(false, 'ssc-tb-primary')} title="Save (Ctrl+S)" onClick={onSave}><i className="fa fa-floppy-o" aria-hidden="true" /> Save</button>
      </div>
    </div>
  );
}
