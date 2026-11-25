import type { Doc, Vec } from './types';
import { newId as defaultNewId } from './ids';

function bounds(doc: Doc): { x0: number; x1: number } | null {
  if (doc.templates.length === 0) return null;
  return {
    x0: Math.min(...doc.templates.map((t) => t.x - t.w / 2)),
    x1: Math.max(...doc.templates.map((t) => t.x + t.w / 2)),
  };
}

/** Appends `incoming` to `base` with fresh ids, placed 1 unit to the right of the base content. */
export function mergeDocs(base: Doc, incoming: Doc, newId: (prefix: string) => string = defaultNewId): Doc {
  const bb = bounds(base); const ib = bounds(incoming);
  const dx = bb && ib ? bb.x1 + 1 - ib.x0 : 0;
  const map = new Map<string, string>();
  const templates = incoming.templates.map((t) => {
    const id = newId('t-'); map.set(t.id, id);
    return { ...t, id, x: t.x + dx };
  });
  const bonds = incoming.bonds.flatMap((b) => {
    const from = map.get(b.from.node); const to = map.get(b.to.node);
    if (!from || !to) return [];
    return [{ ...b, id: newId('b-'), from: { node: from, anchor: [...b.from.anchor] as Vec }, to: { node: to, anchor: [...b.to.anchor] as Vec } }];
  });
  const labels = incoming.labels.flatMap((l) => {
    const node = map.get(l.node);
    if (!node) return [];
    // The Draft block key is dropped so it cannot clash with a label already on the canvas.
    const { key: _key, ...rest } = l;
    return [{ ...rest, id: newId('l-'), node, offset: [l.offset[0], l.offset[1]] as Vec, runs: l.runs.map((r) => ({ ...r })) }];
  });
  return {
    templates: [...base.templates, ...templates],
    bonds: [...base.bonds, ...bonds],
    labels: [...base.labels, ...labels],
  };
}
