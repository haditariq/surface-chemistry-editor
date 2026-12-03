import { useCallback, useMemo, useRef, useState } from 'react';
import { fitBounds } from '../geometry/geometry';
import type { Doc, Vec } from '../model/types';

export const BASE_SCALE = 40;
export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 5;
/** The zoom a drawing opens at. Fitting only goes below it, so small drawings are not enlarged to fill the canvas. */
export const DEFAULT_ZOOM = 0.6;

export interface Viewport {
  /** px per world unit (40 * zoom) */
  scale: number;
  /** screen position of the world origin, in px */
  pan: Vec;
  toScreen(p: Vec): Vec;
  toWorld(px: Vec): Vec;
  zoomAt(px: Vec, factor: number): void;
  /** zoom around the canvas centre */
  zoomBy(factor: number): void;
  panBy(dx: number, dy: number): void;
  fit(doc: Doc): void;
  /** world point at the centre of the canvas */
  centreWorld(): Vec;
  svgRef: React.RefObject<SVGSVGElement>;
}

interface View { zoom: number; pan: Vec }
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const initialView: View = { zoom: DEFAULT_ZOOM, pan: [300, 300] };

/** The view that shows the whole drawing in the middle of a canvas of w x h px. */
export function fitView(doc: Doc, [w, h]: Vec): View {
  const box = fitBounds(doc);
  if (!box) return { zoom: DEFAULT_ZOOM, pan: [w / 2, h / 2] };
  let { x1 } = box;
  const { x0, y0, y1 } = box;
  // Labels sit to the right of their shape; leave room for a typical one.
  if (doc.labels.length) x1 += 3;
  const margin = 40;
  const fill = Math.min((w - 2 * margin) / ((x1 - x0) * BASE_SCALE), (h - 2 * margin) / ((y1 - y0) * BASE_SCALE));
  const zoom = clampZoom(Math.min(fill, DEFAULT_ZOOM));
  const s = BASE_SCALE * zoom;
  return { zoom, pan: [w / 2 - ((x0 + x1) / 2) * s, h / 2 + ((y0 + y1) / 2) * s] };
}

export function useViewport(): Viewport {
  const [view, setView] = useState<View>(initialView);
  const viewRef = useRef(view);
  viewRef.current = view;
  const svgRef = useRef<SVGSVGElement>(null);
  const scale = BASE_SCALE * view.zoom;

  const size = (): Vec => {
    const r = svgRef.current?.getBoundingClientRect();
    return [r?.width || 600, r?.height || 600];
  };

  const zoomAt = useCallback((px: Vec, factor: number) => {
    setView((v) => {
      const zoom = clampZoom(v.zoom * factor);
      const k = zoom / v.zoom;
      return { zoom, pan: [px[0] - (px[0] - v.pan[0]) * k, px[1] - (px[1] - v.pan[1]) * k] };
    });
  }, []);

  return useMemo<Viewport>(() => {
    const toWorld = (px: Vec): Vec => [(px[0] - view.pan[0]) / scale, -(px[1] - view.pan[1]) / scale];
    return {
      scale,
      pan: view.pan,
      svgRef,
      toScreen: (p) => [view.pan[0] + p[0] * scale, view.pan[1] - p[1] * scale],
      toWorld,
      zoomAt,
      zoomBy: (factor) => { const [w, h] = size(); zoomAt([w / 2, h / 2], factor); },
      panBy: (dx, dy) => setView((v) => ({ ...v, pan: [v.pan[0] + dx, v.pan[1] + dy] })),
      centreWorld: () => { const [w, h] = size(); return toWorld([w / 2, h / 2]); },
      fit: (doc) => setView(fitView(doc, size())),
    };
    // size() reads the ref lazily, so it is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, scale, zoomAt]);
}
