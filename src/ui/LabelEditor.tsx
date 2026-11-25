import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Quill from 'quill';
import 'quill/dist/quill.core.css';
import { deltaToRuns, runsToDelta } from '../io/richText';
import type { QuillDelta } from '../io/richText';
import type { Label, TextRun, Vec } from '../model/types';
import { clampShift, FORMAT_BUTTONS, formatState, toggledValue, toolbarPlacement } from './labelFormat';
import type { Box, FormatButton, FormatName, FormatState } from './labelFormat';

export interface LabelEditorProps {
  label: Label | undefined;
  /** left-middle point of the label on screen, relative to the canvas container */
  screenPos: Vec;
  /** same factor as the canvas label: scale / 40 */
  fontScale: number;
  /** runs to commit, or null to cancel */
  onDone(runs: TextRun[] | null): void;
}

const FORMATS = ['bold', 'italic', 'underline', 'script'];
const NO_FORMAT: FormatState = formatState({});
/** Space between the label field and the floating toolbar, px. */
const TOOLBAR_GAP = 10;
/** Room for a button's hover tooltip, which sits on the toolbar's far side from the label (10 px gap + ~22 px tip). */
const TIP_SPACE = 32;

export function LabelEditor({ label, screenPos, fontScale, onDone }: LabelEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const quillRef = useRef<Quill | null>(null);
  const done = useRef(false);
  const tools = useRef<HTMLDivElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const [active, setActive] = useState<FormatState>(NO_FORMAT);
  const [placement, setPlacement] = useState<'above' | 'below'>('above');
  const hint = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState<[number, number]>([0, 0]);
  const shiftRef = useRef<[number, number]>([0, 0]);
  const fmtRef = useRef<(name: FormatName, value: string | boolean) => void>(() => {});

  useEffect(() => {
    const hostEl = host.current!;
    const q = new Quill(hostEl, { formats: FORMATS, modules: { toolbar: false, keyboard: { bindings: {
      enter: { key: 'Enter', handler: () => { finish(true); return false; } },
      escape: { key: 'Escape', handler: () => { finish(false); return false; } },
      // Replaces Quill's default Tab (which inserts a tab character): Tab commits and focus moves on.
      tab: { key: 'Tab', handler: () => { finish(true); return true; } },
      subscript: { key: ',', shortKey: true, handler: () => { fmtRef.current('script', 'sub'); return false; } },
      superscript: { key: '.', shortKey: true, handler: () => { fmtRef.current('script', 'super'); return false; } },
    } } } });
    quillRef.current = q;
    // Button highlights follow the caret / selection.
    const refresh = () => {
      const r = q.getSelection();
      setActive(r ? formatState(q.getFormat(r) as Record<string, unknown>) : NO_FORMAT);
    };
    q.on('selection-change', refresh);
    q.on('text-change', refresh);
    if (label) q.setContents(runsToDelta(label.runs) as never, 'silent');
    q.focus();
    q.setSelection(0, q.getLength(), 'silent');
    refresh();

    function finish(commit: boolean) {
      if (done.current) return;
      done.current = true;
      // Quill always ends the document with a newline; drop it before converting (labels are single-line).
      const runs = commit ? deltaToRuns(q.getContents(0, Math.max(0, q.getLength() - 1)) as unknown as QuillDelta) : null;
      onDoneRef.current(runs);
    }
    const outside = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) finish(true); };
    // Focus leaving the editor commits. A window blur (alt-tab) also fires focusout but the document has lost
    // focus then, so it is ignored: the user comes back to the same open editor.
    const wrapEl = wrap.current!;
    const focusOut = (e: FocusEvent) => {
      if (!document.hasFocus()) return;
      if (e.relatedTarget instanceof Node && wrapEl.contains(e.relatedTarget)) return;
      finish(true);
    };
    wrapEl.addEventListener('focusout', focusOut);
    window.addEventListener('pointerdown', outside, true);
    return () => {
      q.off('selection-change', refresh);
      q.off('text-change', refresh);
      window.removeEventListener('pointerdown', outside, true);
      wrapEl.removeEventListener('focusout', focusOut);
      // StrictMode mounts, unmounts and mounts again on the same host: leave it empty for the next Quill.
      quillRef.current = null;
      hostEl.innerHTML = '';
      hostEl.classList.remove('ql-container');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Boxes of the field, toolbar and hint in canvas-wrap coordinates, without the current clamp shift.
  // Client rects keep sub-pixel precision; the toolbar uses offsets because its pop-in scale would distort its rect.
  const measure = () => {
    const w = wrap.current;
    const parent = w?.parentElement;
    if (!w || !parent || !host.current || !tools.current || !hint.current) return null;
    const p = parent.getBoundingClientRect();
    const [sx, sy] = shiftRef.current;
    const rel = (r: DOMRect): Box => ({ left: r.left - p.left - sx, top: r.top - p.top - sy, right: r.right - p.left - sx, bottom: r.bottom - p.top - sy });
    const origin = rel(w.getBoundingClientRect());
    const t = tools.current;
    return {
      field: rel(host.current.getBoundingClientRect()),
      hint: rel(hint.current.getBoundingClientRect()),
      tools: { left: origin.left + t.offsetLeft, top: origin.top + t.offsetTop, right: origin.left + t.offsetLeft + t.offsetWidth, bottom: origin.top + t.offsetTop + t.offsetHeight },
      bounds: { left: 0, top: 0, right: parent.clientWidth, bottom: parent.clientHeight },
    };
  };

  // The toolbar flips below the label when there is no room above it inside the canvas.
  useLayoutEffect(() => {
    const m = measure();
    if (!m) return;
    setPlacement(toolbarPlacement({ labelTop: m.field.top, labelBottom: m.field.bottom, toolbarHeight: m.tools.bottom - m.tools.top + TIP_SPACE,
      gap: TOOLBAR_GAP, top: m.bounds.top, bottom: m.bounds.bottom }));
  }, [screenPos[0], screenPos[1], fontScale]);

  // Then the whole editor (field + toolbar + hint) is kept inside the canvas wrap, so it never covers the top bar or hint bar.
  useLayoutEffect(() => {
    const m = measure();
    if (!m) return;
    const tipTop = placement === 'above' ? m.tools.top - TIP_SPACE : m.tools.top;
    const tipBottom = placement === 'below' ? m.tools.bottom + TIP_SPACE : m.tools.bottom;
    const union: Box = {
      left: Math.min(m.field.left, m.tools.left, m.hint.left), top: Math.min(m.field.top, tipTop, m.hint.top),
      right: Math.max(m.field.right, m.tools.right, m.hint.right), bottom: Math.max(m.field.bottom, tipBottom, m.hint.bottom),
    };
    const next = clampShift(union, m.bounds);
    if (next[0] !== shiftRef.current[0] || next[1] !== shiftRef.current[1]) { shiftRef.current = next; setShift(next); }
  }, [screenPos[0], screenPos[1], fontScale, placement]);

  const refreshActive = () => {
    const q = quillRef.current;
    const r = q?.getSelection();
    if (q && r) setActive(formatState(q.getFormat(r) as Record<string, unknown>));
  };
  const fmt = (name: FormatName, value: string | boolean) => {
    const q = quillRef.current;
    if (!q) return;
    q.format(name, toggledValue(q.getFormat() as Record<string, unknown>, name, value));
    q.focus();
    refreshActive();
  };
  fmtRef.current = fmt;
  const clear = () => {
    const q = quillRef.current;
    const r = q?.getSelection();
    if (!q || !r) return;
    // A collapsed cursor has no text to clear: removeFormat would restyle the rest of the label,
    // so only the formats typed next are reset.
    if (r.length === 0) FORMATS.forEach((f) => q.format(f, false));
    else q.removeFormat(r.index, r.length);
    q.focus();
    refreshActive();
  };
  // keep focus (and selection) in the editor when a toolbar button is pressed
  const keep = (e: React.MouseEvent) => e.preventDefault();
  const press = (b: FormatButton) => (b.name ? fmt(b.name, b.value) : clear());

  return (
    <div ref={wrap} className={`ssc-label-editor ssc-label-editor--${placement}`} data-testid="label-editor"
      style={{ left: screenPos[0] + shift[0], top: screenPos[1] + shift[1] }}
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div ref={tools} className="ssc-label-tools" role="toolbar" aria-label="Label formatting" data-testid="label-tools" data-placement={placement}>
        {FORMAT_BUTTONS.map((group, gi) => (
          <div key={gi} className="ssc-fmt-group" role="group">
            {group.map((b) => {
              const on = b.state ? active[b.state] : false;
              return (
                <button key={b.icon} type="button" className={`ssc-fmt${on ? ' active' : ''}`} aria-label={b.label} aria-pressed={b.state ? on : undefined}
                  data-tip={b.title} data-testid={`fmt-${b.icon.slice(3)}`} onMouseDown={keep} onClick={() => press(b)}>
                  <i className={`fa ${b.icon}`} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div ref={host} className="ssc-label-input" style={{ fontSize: `${13 * fontScale}px` }} />
      <div ref={hint} className="ssc-label-hint" aria-hidden="true">Enter to save · Esc to cancel</div>
    </div>
  );
}
