import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { Catalog } from '../catalog/catalog';
import { bondDrawSegment, externalBondCounts, externalBondOrders, visibleSegment } from '../geometry/geometry';
import { moleculeDrawing, queryDrawing } from '../geometry/moleculeDrawing';
import type { Action } from '../model/reducer';
import type { Doc, Selection } from '../model/types';
import type { Tool } from '../ui/editorState';
import { usePointerTools } from './usePointerTools';
import type { ContextTarget } from './usePointerTools';
import { spaceBelongsToControl } from '../ui/focus';
import { cursorFor } from './gestures';
import type { Hover } from './gestures';
import { AtomHover, BondHighlight, HOVER, LabelHighlight, NodeHandles, NodeHover, NodeSelection, SELECTED } from './highlights';
import { MoleculeView } from './MoleculeView';
import { SGroupView } from './SGroupView';
import { sgroupDrawings } from '../geometry/sgroupDrawing';
import { BondView } from './BondView';
import { LabelView } from './LabelView';
import type { LabelSizes } from './LabelView';
import { TemplateNodeView } from './TemplateNode';
import { useContentInsets } from './useContentInsets';
import type { Viewport } from './useViewport';

export function Canvas({ doc: committedDoc, catalog, selection, viewport, labelSizes, tool, dispatch, setSelection, onEditLabel, onReplaceShape, onTextMiss, onContextMenu, onStatus, hiddenLabelNode }: {
  hiddenLabelNode?: string | null;
  doc: Doc; catalog: Catalog | null; selection: Selection; viewport: Viewport; labelSizes: MutableRefObject<LabelSizes>;
  tool: Tool; dispatch(a: Action): void; setSelection(s: Selection): void;
  onEditLabel?(nodeId: string): void; onReplaceShape?(nodeId: string): void;
  onTextMiss?(): void; onContextMenu?(t: ContextTarget, x: number, y: number): void;
  /** report hover / drag state upward for the hint bar */
  onStatus?(s: { hover: Hover | null; bondDragging: boolean }): void;
}) {
  const { svgRef, scale, toScreen, zoomAt, panBy } = viewport;
  const contentInsets = useContentInsets();
  const insetsOf = (n: Doc['templates'][number]) => (tools?.resizing?.id === n.id
    ? tools.resizing.insets : contentInsets(catalog?.byId.get(n.templateId)?.url, n.w, n.h));
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const last = useRef<[number, number] | null>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const tools = usePointerTools({ doc: committedDoc, tool, selection, viewport, labelSizes, insetsOf, dispatch, setSelection, onEditLabel, onReplaceShape, onTextMiss, onContextMenu });
  // While dragging, the preview doc is drawn; history only changes on release.
  const doc = tools.preview ?? committedDoc;

  // Wheel must be a non-passive native listener so the page does not scroll.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      viewportRef.current.zoomAt([e.clientX - r.left, e.clientY - r.top], Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [svgRef, zoomAt]);

  useEffect(() => {
      const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || spaceBelongsToControl(e.target) || document.querySelector('.ssc-context-menu') || document.querySelector('.modal.show')) return;
      e.preventDefault();
      setSpaceDown(true);
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpaceDown(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      last.current = [e.clientX, e.clientY];
      setPanning(true);
      return;
    }
    tools.onPointerDown(e);
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!last.current) { tools.onPointerMove(e); return; }
    panBy(e.clientX - last.current[0], e.clientY - last.current[1]);
    last.current = [e.clientX, e.clientY];
  };
  const endPan = (e: React.PointerEvent<SVGSVGElement>) => {
    if (last.current) { last.current = null; setPanning(false); return; }
    tools.onPointerUp(e);
  };
  const onCancel = () => { last.current = null; setPanning(false); tools.onPointerCancel(); };

  const bonds = doc.bonds.flatMap((b) => {
    const seg = bondDrawSegment(doc, b);
    return seg ? [{ b, seg }] : [];
  });
  // Labels and implicit H depend on the shape–atom bonds, so the drawings are rebuilt per doc (and per drag preview).
  const molecules = useMemo(() => {
    const noImplicitH = queryDrawing(doc.molecules);
    return (doc.molecules ?? []).map((m) => ({
      m, drawing: moleculeDrawing(m, doc.source?.version ?? 2000, externalBondOrders(doc, m), noImplicitH, externalBondCounts(doc, m)),
    }));
  }, [doc]);
  const sgroups = useMemo(() => sgroupDrawings(doc), [doc]);
  const hover = tools.hover;
  const hoverAtom = hover?.kind === 'atom'
    ? (doc.molecules ?? []).flatMap((m) => m.atoms).find((a) => a.id === hover.id) : undefined;
  // A handle hover keeps its shape hovered so the handles do not vanish on the way to them.
  const hoverNode = hover?.kind === 'node' || hover?.kind === 'handle' ? doc.templates.find((t) => t.id === hover.id) : undefined;
  const handlesOwnedBySelection = !!hoverNode && selection.nodes.length === 1 && selection.nodes[0] === hoverNode.id;
  const hoverHandles = !!hoverNode && tool.kind === 'select' && !tools.bondDrag;
  // Depends on whether a bond drag is running, not on the gesture object, which changes on every pointermove.
  const bondDragging = !!tools.bondDrag;
  useEffect(() => { onStatus?.({ hover, bondDragging }); }, [hover, bondDragging, onStatus]);
  const sel = {
    nodes: new Set(selection.nodes), bonds: new Set(selection.bonds), labels: new Set(selection.labels), molecules: new Set(selection.molecules),
  };

  return (
    <svg ref={svgRef} className="ssc-canvas" data-testid="canvas"
      style={{ cursor: panning ? 'grabbing' : spaceDown ? 'grab' : cursorFor(tool, tools.hover), touchAction: 'none' }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endPan} onPointerCancel={onCancel} onPointerLeave={tools.onPointerLeave}
      onDoubleClick={tools.onDoubleClick} onContextMenu={tools.onContextMenu} onClick={(e) => { if (!spaceDown) tools.onClick(e); }}
      onAuxClick={(e) => e.preventDefault()}>
      <g data-layer="bond-highlights" pointerEvents="none">
        {bonds.map(({ b }) => {
          const selected = sel.bonds.has(b.id);
          if (!selected && !(hover?.kind === 'bond' && hover.id === b.id)) return null;
          const seg = visibleSegment(doc, b) ?? bondDrawSegment(doc, b);
          return seg && <BondHighlight key={b.id} seg={seg} scale={scale} toScreen={toScreen}
            look={selected ? SELECTED : HOVER} testId={selected ? 'selected-bond' : 'hover-bond'} />;
        })}
      </g>
      <g>
        {bonds.map(({ b, seg }) => (
          <BondView key={b.id} bond={b} seg={seg} scale={scale} toScreen={toScreen} />
        ))}
      </g>
      <g data-layer="molecules">
        {molecules.map(({ m, drawing }) => (
          <MoleculeView key={m.id} molecule={m} drawing={drawing} scale={scale} toScreen={toScreen} selected={sel.molecules.has(m.id)} />
        ))}
        <SGroupView drawings={sgroups} scale={scale} toScreen={toScreen} />
      </g>
      <g>
        {doc.templates.map((n) => (
          <TemplateNodeView key={n.id} node={n} shape={catalog?.byId.get(n.templateId)} scale={scale} toScreen={toScreen} />
        ))}
      </g>
      <g>
        {doc.labels.flatMap((l) => {
          const n = doc.templates.find((t) => t.id === l.node);
          if (!n || l.node === hiddenLabelNode) return [];
          const at = toScreen([n.x + l.offset[0], n.y + l.offset[1]]);
          const size = labelSizes.current.get(l.id);
          const selected = sel.labels.has(l.id);
          const hovered = hover?.kind === 'label' && hover.id === l.id;
          return [
            ...(size && (selected || hovered) ? [<LabelHighlight key={`${l.id}-hl`} at={at} size={size} scale={scale}
              look={selected ? SELECTED : HOVER} testId={selected ? 'selected-label' : 'hover-label'} />] : []),
            <LabelView key={l.id} label={l} scale={scale} sizes={labelSizes}
            at={at} />,
          ];
        })}
      </g>
      <g pointerEvents="none">
        {doc.templates.filter((n) => sel.nodes.has(n.id)).map((n) => (
          <NodeSelection key={n.id} node={n} scale={scale} toScreen={toScreen}
            handles={tool.kind === 'select' && selection.nodes.length === 1} insets={insetsOf(n)} />
        ))}
        {/* Drawn after the selection so the bond-drag target stays visible on a selected shape. */}
        {hoverNode && (tools.bondDrag || !sel.nodes.has(hoverNode.id)) && (
          <NodeHover node={hoverNode} scale={scale} toScreen={toScreen} handles={hoverHandles} insets={insetsOf(hoverNode)} />
        )}
        {hoverAtom && <AtomHover at={[hoverAtom.x, hoverAtom.y]} scale={scale} toScreen={toScreen} />}
        {/* A hovered shape that is selected among several has no selection handles of its own. */}
        {hoverNode && hoverHandles && sel.nodes.has(hoverNode.id) && !handlesOwnedBySelection && (
          <NodeHandles node={hoverNode} toScreen={toScreen} insets={insetsOf(hoverNode)} />
        )}
      </g>
      {tools.bondDrag && tool.kind === 'bond' && (
        <g data-testid="bond-preview" pointerEvents="none">
          <BondView bond={{ id: 'preview', type: tool.bondType, from: tools.bondDrag.from, to: tools.bondDrag.from }}
            seg={[tools.bondDrag.start, tools.bondDrag.cursor]} scale={scale} toScreen={toScreen} colour="#015c8e" />
        </g>
      )}
      {tools.rubber && (() => {
        const [x0, y0] = toScreen(tools.rubber.a);
        const [x1, y1] = toScreen(tools.rubber.b);
        return <rect data-testid="rubber-band" x={Math.min(x0, x1)} y={Math.min(y0, y1)} width={Math.abs(x1 - x0)} height={Math.abs(y1 - y0)}
          fill="rgba(1,92,142,0.08)" stroke="#015c8e" strokeWidth={1} strokeDasharray="4 3" pointerEvents="none" />;
      })()}
    </svg>
  );
}
