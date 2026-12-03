import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { hitLabel, hitNode } from '../geometry/geometry';
import type { Action } from '../model/reducer';
import type { Doc, Selection, Vec } from '../model/types';
import type { Tool } from '../ui/editorState';
import { hoverTarget, IDLE, isAtomId, pointerDown, pointerMove, pointerUp, textClickTarget } from './gestures';
import type { Ctx, Gesture, Hover } from './gestures';
import type { LabelSizes } from './LabelView';
import type { Viewport } from './useViewport';

const BOND_HIT_PX = 6;

export interface PointerToolsProps {
  doc: Doc;
  tool: Tool;
  selection: Selection;
  viewport: Viewport;
  labelSizes: MutableRefObject<LabelSizes>;
  /** Transparent margins of a shape's picture (see Ctx). */
  insetsOf?: Ctx['insetsOf'];
  dispatch(a: Action): void;
  setSelection(s: Selection): void;
  /** Double-click on a shape or label. */
  onEditLabel?(nodeId: string): void;
  /** Alt+double-click on a shape. */
  onReplaceShape?(nodeId: string): void;
  /** Text tool pressed on empty canvas (or a bond): nothing is created, the hint explains why. */
  onTextMiss?(): void;
  /** Right-click; the target is what is under the pointer (a handle counts as its shape). */
  onContextMenu?(target: ContextTarget, clientX: number, clientY: number): void;
}

export type ContextTarget = { kind: 'node' | 'label' | 'bond' | 'molecule'; id: string } | { kind: 'empty' };

/** React wiring for the pure gesture functions. Pan gestures are handled by the caller, which has priority. */
export function usePointerTools(props: PointerToolsProps) {
  const [gesture, setGesture] = useState<Gesture>(IDLE);
  const [preview, setPreview] = useState<Doc | null>(null);
  const [hover, setHoverState] = useState<Hover | null>(null);
  const setHover = (h: Hover | null) => setHoverState((cur) => (JSON.stringify(cur) === JSON.stringify(h) ? cur : h));
  const gestureRef = useRef<Gesture>(IDLE);
  /** Pointer and button that started the gesture; a pointer-up from any other is ignored. */
  const starter = useRef<{ id: number; button: number } | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const set = (g: Gesture) => { gestureRef.current = g; setGesture(g); };
  const cancel = useCallback(() => { starter.current = null; gestureRef.current = IDLE; setGesture(IDLE); setPreview(null); setHoverState(null); }, []);

  const ctx = (): Ctx => {
    const p = propsRef.current;
    return { doc: p.doc, tool: p.tool, selection: p.selection, labelSizes: p.labelSizes.current, hitTol: BOND_HIT_PX / p.viewport.scale, insetsOf: p.insetsOf };
  };
  const world = (e: { clientX: number; clientY: number }): Vec => {
    const p = propsRef.current.viewport;
    const r = p.svgRef.current?.getBoundingClientRect();
    return p.toWorld([e.clientX - (r?.left ?? 0), e.clientY - (r?.top ?? 0)]);
  };

  // A tool change makes the old hover (tint, resize cursor) stale until the next move.
  useEffect(() => { setHoverState(null); }, [props.tool]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && gestureRef.current.kind !== 'idle') cancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancel]);

  // A document change mid-gesture (e.g. Ctrl+Z) makes the gesture's snapshot stale, so it is abandoned.
  const gestureDoc = useRef(props.doc);
  useEffect(() => {
    if (gestureRef.current.kind !== 'idle' && props.doc !== gestureDoc.current) cancel();
    gestureDoc.current = props.doc;
  }, [props.doc, cancel]);

  /** World point of the last primary press, so a Text-tool click that was really a drag can be ignored. */
  const downAt = useRef<Vec | null>(null);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    downAt.current = world(e);
    const r = pointerDown(ctx(), downAt.current, { shift: e.shiftKey });
    if (r.selection) propsRef.current.setSelection(r.selection);
    if (r.gesture.kind === 'idle') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    starter.current = { id: e.pointerId, button: e.button };
    set(r.gesture);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gestureRef.current;
    if (g.kind === 'idle') { setHover(hoverTarget(ctx(), world(e))); return; }
    const w = world(e);
    const r = pointerMove(ctx(), g, w, { shift: e.shiftKey });
    set(r.gesture);
    setPreview(r.preview ?? null);
    // While a bond is being dragged, the shape or atom under the cursor (not the start) is the hover target;
    // an atom is one only when the bond starts on a shape (atom–atom bonds are refused).
    if (g.kind === 'bond') {
      const t = hoverTarget(ctx(), w);
      const fromAtom = t?.kind === 'atom' && isAtomId(propsRef.current.doc, g.from.node);
      setHover(t && (t.kind === 'node' || t.kind === 'atom') && t.id !== g.from.node && !fromAtom ? t : null);
    } else setHover(null);
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const g = gestureRef.current;
    if (g.kind === 'idle') return;
    const st = starter.current;
    if (st && (st.id !== e.pointerId || st.button !== e.button)) return;
    const r = pointerUp(ctx(), g, world(e), { shift: e.shiftKey });
    // The history gets one action for the whole drag.
    if (r.action) propsRef.current.dispatch(r.action);
    if (r.selection) propsRef.current.setSelection(r.selection);
    cancel();
    setHover(null); // recomputed on the next move, against the updated doc
  };

  // The Text tool acts on click, not press: opening the editor on press would let the browser's default
  // focus change (after mousedown) immediately blur it again.
  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const p = propsRef.current;
    if (p.tool.kind !== 'text' || e.button !== 0) return;
    // Free-floating text is not supported: a label is the shape's TextNode in the molfile.
    const target = textClickTarget(ctx(), downAt.current, world(e));
    downAt.current = null;
    if (target === undefined) return; // the pointer moved: a drag, not a click
    if (target) p.onEditLabel?.(target); else p.onTextMiss?.();
  };

  const onContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    e.preventDefault();
    const p = propsRef.current;
    // With the select tool an atom never is a target (it hovers as its molecule).
    const h = hoverTarget({ ...ctx(), tool: { kind: 'select' } }, world(e));
    const target: ContextTarget = !h || h.kind === 'atom' ? { kind: 'empty' } : { kind: h.kind === 'handle' ? 'node' : h.kind, id: h.id };
    p.onContextMenu?.(target, e.clientX, e.clientY);
  };

  const onPointerLeave = () => setHover(null);

  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const p = propsRef.current;
    if (p.tool.kind !== 'select') return;
    const w = world(e);
    const labelId = hitLabel(p.doc, w, p.labelSizes.current);
    const label = labelId ? p.doc.labels.find((l) => l.id === labelId) : undefined;
    if (label) { p.onEditLabel?.(label.node); return; }
    const node = hitNode(p.doc, w);
    if (!node) return;
    if (e.altKey) p.onReplaceShape?.(node);
    else p.onEditLabel?.(node);
  };

  const rubber = gesture.kind === 'rubber' ? gesture : null;
  const bondDrag = gesture.kind === 'bond' ? gesture : null;
  // The shape being resized keeps the margins it had at the press, so its handles stay under the pointer.
  const resizing = gesture.kind === 'resize' ? { id: gesture.id, insets: gesture.insets } : null;
  return { preview, resizing, hover: gesture.kind === 'idle' || gesture.kind === 'bond' ? hover : null, rubber, bondDrag, onPointerLeave, onPointerDown, onPointerMove, onPointerUp, onPointerCancel: cancel, onDoubleClick, onContextMenu, onClick };
}
