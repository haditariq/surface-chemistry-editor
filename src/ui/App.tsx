import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Canvas } from '../canvas/Canvas';
import type { LabelSizes } from '../canvas/LabelView';
import { useViewport } from '../canvas/useViewport';
import { readMolfile } from '../io/molfileReader';
import { loadCatalog } from '../catalog/catalog';
import type { Catalog, Shape } from '../catalog/catalog';
import { newId } from '../model/ids';
import { docBounds } from '../geometry/geometry';
import { MergeConflictError, mergeDocs } from '../model/merge';
import { parseAny } from '../io/fileIO';
import { defaultLabelOffset, isDocEmpty } from '../model/types';
import { freeSpot } from '../model/placement';
import { resetSizeAction } from '../model/resize';
import type { Vec } from '../model/types';
import { installEmbedApi } from '../api/embed';
import type { EmbedHandle } from '../api/embed';
import { editorReducer, EditorContext, initialEditorState, useEditor } from './editorState';
import type { EditorAction, EditorApi } from './editorState';
import { ShapePicker } from './ShapePicker';
import { ShapePanel } from './ShapePanel';
import { HintBar } from './HintBar';
import { hintText } from './hint';
import { ContextMenu } from './ContextMenu';
import { menuItems, resetPositionAction } from './contextMenu';
import type { ContextTarget } from '../canvas/usePointerTools';
import type { Hover } from '../canvas/gestures';
import type { BondType } from '../model/types';
import { SaveDialog } from './SaveDialog';
import { AboutDialog } from './AboutDialog';
import { OpenDialog } from './OpenDialog';
import type { PastedText } from './OpenDialog';
import type { Doc } from '../model/types';
import { keyToToolChange, Toolbar } from './Toolbar';
import { LabelEditor } from './LabelEditor';
import { labelCommitAction } from './labelCommit';
import type { TextRun } from '../model/types';

export { useEditor };

export interface AppProps {
  /** Overrides; by default these drive the built-in canvas viewport. */
  getViewportCentre?: () => Vec;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onFit?: () => void;
}

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
}

export function App(props: AppProps) {
  const viewport = useViewport();
  const labelSizes = useRef<LabelSizes>(new Map());
  const getViewportCentre = props.getViewportCentre ?? viewport.centreWorld;
  const onZoomIn = props.onZoomIn ?? (() => viewport.zoomBy(1.25));
  const onZoomOut = props.onZoomOut ?? (() => viewport.zoomBy(0.8));
  const [state, reactDispatch] = useReducer(editorReducer, undefined, initialEditorState);
  // Mirror of the reducer state, advanced synchronously so the host API never reads a stale render.
  const stateRef = useRef(state);
  const rawDispatch = useCallback((a: EditorAction) => {
    stateRef.current = editorReducer(stateRef.current, a);
    reactDispatch(a);
  }, []);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [openOpen, setOpenOpen] = useState(false);
  const [pasted, setPasted] = useState<PastedText | null>(null);
  // Set while the host loaded a structure with real atoms; the editor is locked and hands it back unchanged.
  const [protectedMsg, setProtectedMsg] = useState<string | null>(null);
  const protectedRef = useRef(false);
  protectedRef.current = protectedMsg !== null;
  const [replaceNode, setReplaceNode] = useState<string | null>(null);
  const [editingLabelNode, setEditingLabelNode] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ target: ContextTarget; at: [number, number] } | null>(null);
  // Bumped on every edit start so clicking the shape being edited remounts a fresh editor.
  const [editSeq, setEditSeq] = useState(0);
  const startEdit = useCallback((nodeId: string) => { setEditSeq((n) => n + 1); setEditingLabelNode(nodeId); }, []);
  const [textMiss, setTextMiss] = useState(false);
  const [status, setStatus] = useState<{ hover: Hover | null; bondDragging: boolean }>({ hover: null, bondDragging: false });
  const lastBond = useRef<BondType>('single');
  if (state.tool.kind === 'bond') lastBond.current = state.tool.bondType;
  const closeMenu = useCallback(() => setMenu(null), []);
  // The "labels belong to a shape" message only applies until the tool or the editing state changes.
  useEffect(() => { setTextMiss(false); }, [state.tool.kind, editingLabelNode]);

  useEffect(() => { loadCatalog().then(setCatalog).catch((e) => console.error('catalog load failed', e)); }, []);

  const api: EditorApi = useMemo(() => ({
    state,
    dispatch: (action) => rawDispatch({ type: 'doc', action }),
    setTool: (tool) => rawDispatch({ type: 'setTool', tool }),
    setSelection: (selection) => rawDispatch({ type: 'setSelection', selection }),
    undo: () => rawDispatch({ type: 'undo' }),
    redo: () => rawDispatch({ type: 'redo' }),
    clear: () => rawDispatch({ type: 'clear' }),
  }), [state]);

  const embedRef = useRef<EmbedHandle | null>(null);
  useEffect(() => {
    if (!catalog) return;
    embedRef.current = installEmbedApi(
      () => stateRef.current.history.present,
      (action) => rawDispatch({ type: 'doc', action }),
      catalog,
      // A freshly loaded drawing can sit anywhere in molfile coordinates: fit it into view.
      { reset: (doc) => { rawDispatch({ type: 'reset', doc }); viewportRef.current.fit(doc); }, protect: setProtectedMsg },
    );
  }, [catalog, rawDispatch]);
  const presentDoc = state.history.present;
  // Compare with the previous run, not the initial doc: undo can restore the initial object.
  const prevDoc = useRef(presentDoc);
  useEffect(() => {
    if (presentDoc === prevDoc.current) return;
    prevDoc.current = presentDoc;
    embedRef.current?.notifyChange();
  }, [presentDoc]);

  const apiRef = useRef(api);
  apiRef.current = api;
  const pickerOpenRef = useRef(false);
  pickerOpenRef.current = pickerOpen || saveOpen || openOpen || aboutOpen || menu !== null;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const onFit = props.onFit ?? (() => viewportRef.current.fit(apiRef.current.state.history.present));
  // The key handler is installed once, so it reads the latest callbacks and last bond through refs.
  const onFitRef = useRef(onFit); onFitRef.current = onFit;
  const onZoomInRef = useRef(onZoomIn); onZoomInRef.current = onZoomIn;
  const onZoomOutRef = useRef(onZoomOut); onZoomOutRef.current = onZoomOut;
  const lastBondRef = lastBond;

  // Dev only: ?fixture=sample731 loads the sample molfile so the renderer can be checked by eye.
  useEffect(() => {
    if (!import.meta.env.DEV || !catalog) return;
    if (new URLSearchParams(location.search).get('fixture') !== 'sample731') return;
    import('../../tests/fixtures/sample731.mol?raw').then((m) => {
      const { doc } = readMolfile(m.default, catalog);
      rawDispatch({ type: 'doc', action: { type: 'load', doc } });
      viewportRef.current.fit(doc);
    });
  }, [catalog]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Locked on a protected structure: no shortcut may open dialogs or touch the (empty) document.
      if (protectedRef.current) return;
      const mod = e.ctrlKey || e.metaKey;
      const k0 = e.key.toLowerCase();
      // Override the browser's Save / Open even while typing or while a dialog is up.
      if (mod && !e.altKey && !e.shiftKey && (k0 === 's' || k0 === 'o')) {
        e.preventDefault();
        if (!pickerOpenRef.current) (k0 === 's' ? setSaveOpen : setOpenOpen)(true);
        return;
      }
      if (isTyping(e.target) || pickerOpenRef.current) return;
      const ed = apiRef.current;
      if (mod) {
        const k = e.key.toLowerCase();
        if (k === 'a') {
          e.preventDefault();
          const d = ed.state.history.present;
          ed.setSelection({ nodes: d.templates.map((t) => t.id), bonds: d.bonds.map((b) => b.id), labels: d.labels.map((l) => l.id), molecules: (d.molecules ?? []).map((m) => m.id) });
        }
        else if (k === 'z') { e.preventDefault(); e.shiftKey ? ed.redo() : ed.undo(); }
        else if (k === 'y') { e.preventDefault(); ed.redo(); }
        else if (e.key === 'Delete') { e.preventDefault(); ed.clear(); }
        return;
      }
      if (e.altKey) return;
      if (e.key === 'Escape') { ed.setTool({ kind: 'select' }); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const s = ed.state.selection;
        if (s.nodes.length + s.bonds.length + s.labels.length + s.molecules.length > 0) {
          e.preventDefault();
          ed.dispatch({ type: 'deleteItems', templates: s.nodes, bonds: s.bonds, labels: s.labels, molecules: s.molecules });
        }
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'f') { onFitRef.current(); return; }
      if (key === '+' || key === '=') { onZoomInRef.current(); return; }
      if (key === '-' || key === '−') { onZoomOutRef.current(); return; }
      const t = keyToToolChange(e.key, ed.state.tool, lastBondRef.current);
      if (t) ed.setTool(t);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Replace mode only (the modal picker): the new shape keeps the replaced shape's current size. */
  const placeShape = useCallback((shape: Shape) => {
    if (replaceNode) {
      // Replacing keeps the shape's current size, so a resized shape stays the size the user gave it
      // ("Reset size" is the way back to the catalog size).
      const current = apiRef.current.state.history.present.templates.find((t) => t.id === replaceNode);
      apiRef.current.dispatch({ type: 'replaceTemplate', id: replaceNode, templateId: shape.templateId, w: current?.w ?? shape.w, h: current?.h ?? shape.h });
    }
    setReplaceNode(null);
    setPickerOpen(false);
  }, [replaceNode]);

  // Placing goes through the document, and the embed API prefetches shape images on every committed change.
  const addShapeAt = useCallback((shape: Shape, at: Vec) => {
    const id = newId('t-'); // computed before dispatch: the reducer must stay pure
    rawDispatch({ type: 'doc', action: { type: 'addTemplate', id, templateId: shape.templateId, w: shape.w, h: shape.h, at } });
    rawDispatch({ type: 'setSelection', selection: { nodes: [id], bonds: [], labels: [], molecules: [] } });
  }, [rawDispatch]);
  const clickShape = useCallback((shape: Shape) => {
    addShapeAt(shape, freeSpot(stateRef.current.history.present, getViewportCentre(), shape.w, shape.h));
  }, [addShapeAt, getViewportCentre]);
  const canvasPoint = (cx: number, cy: number): Vec | null => {
    const r = viewportRef.current.svgRef.current?.getBoundingClientRect();
    if (!r || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
    return viewportRef.current.toWorld([cx - r.left, cy - r.top]);
  };
  const dropShape = useCallback((shape: Shape, cx: number, cy: number) => {
    const p = canvasPoint(cx, cy);
    if (p) addShapeAt(shape, p);
  }, [addShapeAt]);

  const onContextMenu = useCallback((target: ContextTarget, x: number, y: number) => {
    const ed = apiRef.current;
    const sel = ed.state.selection;
    // Right-click on an unselected item selects it first.
    if (target.kind === 'node' && !sel.nodes.includes(target.id)) ed.setSelection({ nodes: [target.id], bonds: [], labels: [], molecules: [] });
    if (target.kind === 'bond' && !sel.bonds.includes(target.id)) ed.setSelection({ nodes: [], bonds: [target.id], labels: [], molecules: [] });
    if (target.kind === 'label' && !sel.labels.includes(target.id)) ed.setSelection({ nodes: [], bonds: [], labels: [target.id], molecules: [] });
    if (target.kind === 'molecule' && !sel.molecules.includes(target.id)) ed.setSelection({ nodes: [], bonds: [], labels: [], molecules: [target.id] });
    setMenu({ target, at: [x, y] });
  }, []);

  const runMenu = (id: string) => {
    const target = menu?.target;
    setMenu(null);
    if (!target) return;
    const ed = apiRef.current;
    const d = ed.state.history.present;
    if (target.kind === 'empty') {
      if (id === 'selectAll') ed.setSelection({ nodes: d.templates.map((t) => t.id), bonds: d.bonds.map((b) => b.id), labels: d.labels.map((l) => l.id), molecules: (d.molecules ?? []).map((m) => m.id) });
      else if (id === 'fit') onFit();
      else if (id === 'open') setOpenOpen(true);
      else if (id === 'save') setSaveOpen(true);
      return;
    }
    const label = target.kind === 'label' ? d.labels.find((l) => l.id === target.id) : undefined;
    const nodeId = target.kind === 'node' ? target.id : label?.node;
    const node = nodeId ? d.templates.find((t) => t.id === nodeId) : undefined;
    if (id === 'editLabel' && node) startEdit(node.id);
    else if (id === 'replace' && node) { setReplaceNode(node.id); setPickerOpen(true); }
    else if (id === 'resetSize' && node) {
      const shape = catalog?.byId.get(node.templateId);
      if (shape) ed.dispatch(resetSizeAction(node, shape));
    } else if (id === 'resetPosition' && label && node) {
      const action = resetPositionAction(label, node);
      if (action) ed.dispatch(action);
    } else if (id === 'delete') {
      const only = (kind: ContextTarget['kind']) => (target.kind === kind ? [target.id] : []);
      ed.dispatch({ type: 'deleteItems', templates: only('node'), bonds: only('bond'), labels: only('label'), molecules: only('molecule') });
    } else if (id.startsWith('bond:') && target.kind === 'bond') {
      ed.dispatch({ type: 'setBondType', id: target.id, bondType: id.slice(5) as BondType });
    }
  };

  const getSvg = useCallback(() => (embedRef.current ? embedRef.current.getSvg() : Promise.resolve('')), []);
  const openAsNew = useCallback((d: Doc) => {
    rawDispatch({ type: 'reset', doc: d });
    viewportRef.current.fit(d);
    embedRef.current?.prefetch(d);
  }, [rawDispatch]);
  const addToCanvas = useCallback((d: Doc) => {
    if (!docBounds(d)) return; // no shapes or atoms: no no-op history entry
    const base = stateRef.current.history.present;
    const merged = mergeDocs(base, d, newId); // throws on a V2000/V3000 clash; the Open dialog shows it
    rawDispatch({ type: 'doc', action: { type: 'merge', merged } });
    rawDispatch({ type: 'setSelection', selection: {
      nodes: merged.templates.slice(base.templates.length).map((t) => t.id),
      bonds: merged.bonds.slice(base.bonds.length).map((b) => b.id),
      labels: merged.labels.slice(base.labels.length).map((l) => l.id),
      molecules: (merged.molecules ?? []).slice(base.molecules?.length ?? 0).map((m) => m.id),
    } });
    embedRef.current?.prefetch(merged);
  }, [rawDispatch]);

  // Ctrl+V on the canvas works like "Add to canvas". A paste that cannot be added cleanly opens the Open dialog
  // with the text and its message, so nothing pasted is lost without a word.
  const pasteRef = useRef<(text: string) => void>(() => {});
  pasteRef.current = (text: string) => {
    const show = (p: PastedText) => { setPasted(p); setOpenOpen(true); };
    if (!catalog) { show({ text, error: 'Shapes are still loading, try again in a moment.', warnings: [] }); return; }
    const r = parseAny(text, catalog);
    if ('error' in r) { show({ text, error: r.error, warnings: [] }); return; }
    try { addToCanvas(r.doc); } catch (e) {
      if (!(e instanceof MergeConflictError)) throw e;
      show({ text, error: e.message, warnings: [] }); return;
    }
    if (r.warnings.length > 0) show({ text: '', error: null, warnings: r.warnings });
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // Text boxes, open dialogs and a locked editor keep the browser's own paste.
      if (protectedRef.current || pickerOpenRef.current || isTyping(e.target)) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text.trim()) return;
      e.preventDefault();
      pasteRef.current(text);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const doc = state.history.present;
  const editingNode = editingLabelNode ? doc.templates.find((t) => t.id === editingLabelNode) : undefined;
  const editor = editingNode
    ? { node: editingNode, label: doc.labels.find((l) => l.node === editingNode.id), offset: doc.labels.find((l) => l.node === editingNode.id)?.offset ?? defaultLabelOffset(editingNode) }
    : null;
  const finishLabelEdit = (ed: NonNullable<typeof editor>, runs: TextRun[] | null) => {
    setEditingLabelNode(null);
    if (!runs) return;
    const action = labelCommitAction(ed.label, runs, ed.node.id);
    if (action) apiRef.current.dispatch(action);
  };

  const menuKind = menu?.target.kind;
  const menuCurrent = menu?.target.kind === 'bond' ? `bond:${doc.bonds.find((b) => b.id === (menu.target as { id: string }).id)?.type}` : undefined;
  const hint = hintText({
    tool: state.tool, hover: status.hover, docEmpty: isDocEmpty(doc),
    editingLabel: editingLabelNode !== null, bondDragging: status.bondDragging, textMiss,
  });

  return (
    <EditorContext.Provider value={api}>
      <div className="ssc-app">
        <Toolbar onSave={() => setSaveOpen(true)} onOpen={() => setOpenOpen(true)} onAbout={() => setAboutOpen(true)} onZoomIn={onZoomIn} onZoomOut={onZoomOut} onFit={onFit}
          onZoomReset={() => viewport.zoomBy(40 / viewport.scale)} zoomPercent={(viewport.scale / 40) * 100}
          locked={protectedMsg !== null} />
        <div className="ssc-main">
        <ShapePanel catalog={catalog} scale={viewport.scale} onClick={clickShape} onDrop={dropShape}
          overCanvas={(x, y) => canvasPoint(x, y) !== null} />
        <div className="ssc-canvas-wrap">
        <Canvas hiddenLabelNode={editingLabelNode} doc={state.history.present} catalog={catalog} selection={state.selection} viewport={viewport} labelSizes={labelSizes}
          tool={state.tool} dispatch={api.dispatch} setSelection={api.setSelection}
          onEditLabel={startEdit} onReplaceShape={(id) => { setReplaceNode(id); setPickerOpen(true); }}
          onTextMiss={() => setTextMiss(true)} onContextMenu={onContextMenu} onStatus={setStatus} />
        {isDocEmpty(doc) && protectedMsg === null && (
          <div className="ssc-empty-hint">
            <p className="ssc-empty-title" data-testid="empty-placeholder">Drag shapes here</p>
            <p className="ssc-empty-sub">or click one in the panel to add it</p>
          </div>
        )}
        {editor && (
          <LabelEditor key={`${editor.node.id}-${editSeq}`} label={editor.label} fontScale={viewport.scale / 40}
            screenPos={viewport.toScreen([editor.node.x + editor.offset[0], editor.node.y + editor.offset[1]])}
            onDone={(runs) => finishLabelEdit(editor, runs)} />
        )}
        </div>
        </div>
        <HintBar text={hint} zoomPercent={(viewport.scale / 40) * 100} />
        {protectedMsg !== null && (
          <div className="ssc-protected" role="alert">
            <div className="ssc-protected-card">
              <p className="ssc-protected-title">Not a surface drawing</p>
              <p className="ssc-protected-body">{protectedMsg}</p>
            </div>
          </div>
        )}
        {menu && menuKind && <ContextMenu items={menuItems(menuKind)} at={menu.at} current={menuCurrent} onPick={runMenu} onClose={closeMenu} />}
        <ShapePicker catalog={catalog} show={pickerOpen} replaceMode onClose={() => { setPickerOpen(false); setReplaceNode(null); }} onPick={placeShape} />
        <AboutDialog show={aboutOpen} onClose={() => setAboutOpen(false)} />
        <SaveDialog show={saveOpen} doc={doc} catalog={catalog} getSvg={getSvg} onClose={() => setSaveOpen(false)} />
        <OpenDialog show={openOpen} catalog={catalog} pasted={pasted} onClose={() => { setOpenOpen(false); setPasted(null); }} onOpenAsNew={openAsNew} onAddToCanvas={addToCanvas} />
      </div>
    </EditorContext.Provider>
  );
}
