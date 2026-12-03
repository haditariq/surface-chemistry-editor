import { HANDLES } from '../model/resize';
import type { Handle } from '../model/resize';
import { handlePoint } from '../geometry/geometry';
import { contentRect } from '../geometry/contentBox';
import type { Insets } from '../geometry/contentBox';
import type { TemplateNode, Vec } from '../model/types';

/**
 * Hover and selection look, measured from the real Ketcher demo (see the task 14a report).
 * Sizes are screen pixels at 100% zoom (40 px per unit) and scale with the zoom.
 */
export const HOVER = { fill: '#ccffdd', stroke: '#0097a8', strokeWidth: 1.2 } as const;
export const SELECTED = { fill: '#57ff8f', stroke: '#57ff8f', strokeWidth: 1 } as const;
/** Shape selection (images could not be measured): Ketcher's green, translucent over the opaque image, 2 px stroke. */
export const SHAPE_SELECTED = { fill: '#57ff8f', fillOpacity: 0.35, stroke: '#57ff8f', strokeWidth: 2 } as const;
/**
 * Selected molecule: its bond primitives redrawn under it in the selection green, 10 screen px wide at any zoom,
 * plus a disc (radius in world units) under each atom.
 */
export const MOLECULE_SELECTED = { colour: '#57ff8f', strokePx: 10, opacity: 0.5, atomRadius: 0.18 } as const;
/** Hovered atom (bond tool): circle radius in world units. */
const ATOM_HOVER_RADIUS = 0.3;
const BOND_HALF_HEIGHT = 10.5;
const BOND_END_OVERSHOOT = 2.8;
const LABEL_RADIUS = 5;
const HANDLE_PX = 8;

type Look = { fill: string; stroke: string; strokeWidth: number };

/** Rounded capsule around a bond segment, drawn under the bond line. */
export function BondHighlight({ seg, scale, toScreen, look, testId }: {
  seg: [Vec, Vec]; scale: number; toScreen(p: Vec): Vec; look: Look; testId: string;
}) {
  const k = scale / 40;
  const [ax, ay] = toScreen(seg[0]);
  const [bx, by] = toScreen(seg[1]);
  const len = Math.hypot(bx - ax, by - ay) + 2 * BOND_END_OVERSHOOT * k;
  const h = 2 * BOND_HALF_HEIGHT * k;
  const angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  const cx = (ax + bx) / 2;
  const cy = (ay + by) / 2;
  return (
    <rect data-testid={testId} x={-len / 2} y={-h / 2} width={len} height={h} rx={h / 2} ry={h / 2}
      transform={`translate(${cx} ${cy}) rotate(${angle})`}
      fill={look.fill} stroke={look.stroke} strokeWidth={look.strokeWidth * k} pointerEvents="none" />
  );
}

/** Rounded rectangle around a label's text box, drawn under the text. `at` is the left-middle point. */
export function LabelHighlight({ at, size, scale, look, testId }: {
  at: Vec; size: { w: number; h: number }; scale: number; look: Look; testId: string;
}) {
  const k = scale / 40;
  const w = size.w * scale;
  const h = size.h * scale;
  return (
    <rect data-testid={testId} x={at[0]} y={at[1] - h / 2} width={w} height={h} rx={LABEL_RADIUS * k} ry={LABEL_RADIUS * k}
      fill={look.fill} stroke={look.stroke} strokeWidth={look.strokeWidth * k} pointerEvents="none" />
  );
}

/** Hover over a shape: a translucent tint over the image (the image is opaque, so it cannot go underneath). */
export function NodeHover({ node, scale, toScreen, handles, insets }: {
  node: TemplateNode; scale: number; toScreen(p: Vec): Vec; handles?: boolean; insets?: Insets;
}) {
  const k = scale / 40;
  // Only the visible part of the picture is tinted, and the resize handles sit on its edges.
  const box = contentRect(node, insets);
  const [cx, cy] = toScreen([box.x, box.y]);
  const w = box.w * scale;
  const h = box.h * scale;
  return (
    <g pointerEvents="none">
      <rect data-testid="hover-node" x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={LABEL_RADIUS * k} ry={LABEL_RADIUS * k}
        fill={HOVER.fill} fillOpacity={0.35} stroke={HOVER.stroke} strokeWidth={HOVER.strokeWidth * k} />
      {handles && <NodeHandles node={node} toScreen={toScreen} insets={insets} />}
    </g>
  );
}

/** The 8 resize handles of a shape, on the visible part of its picture when the insets are known. */
export function NodeHandles({ node, toScreen, insets }: { node: TemplateNode; toScreen(p: Vec): Vec; insets?: Insets }) {
  return <g data-testid="hover-handles" data-handles-of={node.id}>{HANDLES.map((hd) => <HandleSquare key={hd} handle={hd} at={toScreen(handlePoint(node, hd, insets))} />)}</g>;
}

/** Selected shape: tinted rounded rect over the image, plus the 8 resize handles when it is the only selection. */
export function NodeSelection({ node, scale, toScreen, handles, insets }: {
  node: TemplateNode; scale: number; toScreen(p: Vec): Vec; handles: boolean; insets?: Insets;
}) {
  const k = scale / 40;
  const box = contentRect(node, insets);
  const [cx, cy] = toScreen([box.x, box.y]);
  const w = box.w * scale;
  const h = box.h * scale;
  return (
    <g data-testid="selected-node" data-node-selected={node.id} pointerEvents="none">
      <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={LABEL_RADIUS * k} ry={LABEL_RADIUS * k}
        fill={SHAPE_SELECTED.fill} fillOpacity={SHAPE_SELECTED.fillOpacity} stroke={SHAPE_SELECTED.stroke} strokeWidth={SHAPE_SELECTED.strokeWidth * k} />
      {handles && HANDLES.map((hd) => <HandleSquare key={hd} handle={hd} at={toScreen(handlePoint(node, hd, insets))} />)}
    </g>
  );
}

function HandleSquare({ handle, at }: { handle: Handle; at: Vec }) {
  return (
    <rect data-testid={`handle-${handle}`} x={at[0] - HANDLE_PX / 2} y={at[1] - HANDLE_PX / 2} width={HANDLE_PX} height={HANDLE_PX}
      fill="#ffffff" stroke="#0097a8" strokeWidth={1} />
  );
}

/** Bond tool over an atom: a translucent circle round it. */
export function AtomHover({ at, scale, toScreen }: { at: Vec; scale: number; toScreen(p: Vec): Vec }) {
  const k = scale / 40;
  const [cx, cy] = toScreen(at);
  return (
    <circle data-testid="hover-atom" cx={cx} cy={cy} r={ATOM_HOVER_RADIUS * scale} pointerEvents="none"
      fill={HOVER.fill} fillOpacity={0.35} stroke={HOVER.stroke} strokeWidth={HOVER.strokeWidth * k} />
  );
}
