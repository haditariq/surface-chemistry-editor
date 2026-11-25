import type { Bond, Doc, Label, TemplateNode, Vec } from '../model/types';

export interface NativeDoc {
  format: 'surface-chemistry-editor';
  version: 1;
  templates: TemplateNode[];
  bonds: Bond[];
  labels: Label[];
}

const copyVec = (v: Vec): Vec => [v[0], v[1]];

export function toNative(doc: Doc): NativeDoc {
  return {
    format: 'surface-chemistry-editor',
    version: 1,
    templates: doc.templates.map((t) => ({ ...t })),
    bonds: doc.bonds.map((b) => ({
      ...b,
      from: { node: b.from.node, anchor: copyVec(b.from.anchor) },
      to: { node: b.to.node, anchor: copyVec(b.to.anchor) },
    })),
    labels: doc.labels.map((l) => ({ ...l, offset: copyVec(l.offset), runs: l.runs.map((r) => ({ ...r })) })),
  };
}

export function fromNative(json: unknown): Doc {
  const raw = json as Partial<NativeDoc> | null;
  if (!raw || typeof raw !== 'object' || raw.format !== 'surface-chemistry-editor' || raw.version !== 1
    || !Array.isArray(raw.templates) || !Array.isArray(raw.bonds) || !Array.isArray(raw.labels)) {
    throw new Error('Unsupported format');
  }
  const { templates, bonds, labels } = toNative({ templates: raw.templates, bonds: raw.bonds, labels: raw.labels });
  return { templates, bonds, labels };
}
