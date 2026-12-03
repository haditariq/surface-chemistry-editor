import type { Doc, Label, Vec } from '../model/types';
import { planCtab, writeCtab } from './ctabWriter';
import { runsToDraft } from './richText';

// Round to 4 decimals; "+ 0" turns -0 into 0.
const r4 = (n: number) => Math.round(n * 1e4) / 1e4 + 0;
const r4v = (v: Vec): Vec => [r4(v[0]), r4(v[1])];

// Deterministic 6-char [a-z0-9] key: 31-multiplier string hash of the label id, in base36, left-padded with '0'.
function deriveKey(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
  return h.toString(36).padStart(6, '0').slice(-6);
}

/** Plain text always; runs only when the label carries formatting or several runs. */
function labelJson(l: Label, key: string) {
  const text = l.runs.map((r) => r.text).join('');
  const formatted = l.runs.length > 1 || l.runs.some((r) => r.bold || r.italic || r.underline || r.sub || r.sup);
  const runs = l.runs.map((r) => ({
    t: r.text, ...(r.bold && { b: true }), ...(r.italic && { i: true }), ...(r.underline && { u: true }),
    ...(r.sub && { sub: true }), ...(r.sup && { sup: true }),
  }));
  return { text, ...(formatted && { runs }), key, dx: r4(l.offset[0]), dy: r4(l.offset[1]) };
}

export function writeMolfile(doc: Doc, opts: { programLine?: string } = {}): string {
  const program = opts.programLine ?? 'SurfaceChemistryEditor 1.0';
  const plan = planCtab(doc);
  const { shapes, shapeBonds } = plan;
  const out: string[] = ['', program, '', ...writeCtab(doc, plan), 'M  END'];

  // PolymersList and SurfaceChemistry use absolute atom indices.
  if (shapes.length) {
    out.push('> <PolymersList>');
    out.push(shapes.map(({ t, atom }) => `${atom}/${t.templateId}/${t.h.toFixed(2)}-${t.w.toFixed(2)}`).join(' '));
  }

  // TextNode index and alias use the shape's ordinal among shapes (equal to the atom index when there are no molecules).
  const ordinal = new Map(shapes.map(({ t }, n) => [t.id, n]));
  const labels = doc.labels
    .filter((l) => ordinal.has(l.node))
    .map((l) => ({ l, n: ordinal.get(l.node)! }))
    .sort((a, b) => a.n - b.n);
  if (labels.length) {
    out.push('> <TextNode>');
    for (const { l, n } of labels) {
      const key = l.key ?? deriveKey(l.id);
      out.push(`${n}#${key}#t_${shapes[n].t.templateId}_${n}#${runsToDraft(l.runs, key)}`);
    }
    out.push('> </TextNode>');
  }

  // One readable JSON line with everything this editor needs. PolymersList and TextNode above stay
  // exactly as Chemotion's Ketcher path reads them; this block only adds what they cannot carry.
  // shapes[] lists only shape atoms, bonds[] only bonds with a shape end.
  if (shapes.length) {
    const labelByNode = new Map(labels.map(({ l }) => [l.node, l]));
    out.push('> <SurfaceChemistry>');
    out.push(JSON.stringify({
      v: 2,
      shapes: shapes.map(({ t, atom }) => {
        const l = labelByNode.get(t.id);
        return l ? { atom, template: t.templateId, h: r4(t.h), w: r4(t.w), label: labelJson(l, l.key ?? deriveKey(l.id)) } : { atom, template: t.templateId, h: r4(t.h), w: r4(t.w) };
      }),
      bonds: shapeBonds.map(({ b, bond }) => ({ bond, type: b.type, from: r4v(b.from.anchor), to: r4v(b.to.anchor) })),
    }));
  }

  out.push(...(doc.sdExtra ?? []), '$$$$', '');
  return out.join('\n');
}
