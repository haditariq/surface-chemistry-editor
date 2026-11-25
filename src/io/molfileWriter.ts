import type { Doc, Label, Vec } from '../model/types';
import { bondInfo } from '../model/bondTypes';
import { runsToDraft } from './richText';

const f4 = (n: number) => n.toFixed(4);
const pad3 = (n: number) => String(n).padStart(3, ' ');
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
  const index = new Map(doc.templates.map((t, i) => [t.id, i]));
  // Bonds whose ends were deleted are dropped rather than written dangling.
  const bonds = doc.bonds.filter((b) => index.has(b.from.node) && index.has(b.to.node));
  const v3000 = bonds.some((b) => bondInfo(b.type).needsV3000);

  const out: string[] = ['', program, ''];
  if (v3000) {
    out.push('  0  0  0     0  0            999 V3000');
    out.push('M  V30 BEGIN CTAB');
    out.push(`M  V30 COUNTS ${doc.templates.length} ${bonds.length} 0 0 0`);
    out.push('M  V30 BEGIN ATOM');
    doc.templates.forEach((t, i) => out.push(`M  V30 ${i + 1} R# ${f4(t.x)} ${f4(t.y)} 0 0`));
    out.push('M  V30 END ATOM');
    out.push('M  V30 BEGIN BOND');
    bonds.forEach((b, i) => {
      const { type, cfg } = bondInfo(b.type).v3000;
      const a1 = index.get(b.from.node)! + 1;
      const a2 = index.get(b.to.node)! + 1;
      out.push(`M  V30 ${i + 1} ${type} ${a1} ${a2}${cfg > 0 ? ` CFG=${cfg}` : ''}`);
    });
    out.push('M  V30 END BOND');
    out.push('M  V30 END CTAB');
  } else {
    out.push(`${pad3(doc.templates.length)}${pad3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`);
    for (const t of doc.templates) {
      out.push(`${f4(t.x).padStart(10)}${f4(t.y).padStart(10)}${f4(0).padStart(10)} ${'R#'.padEnd(3)}${'  0'.repeat(12)}`);
    }
    for (const b of bonds) {
      const { type, stereo } = bondInfo(b.type).v2000;
      out.push(`${pad3(index.get(b.from.node)! + 1)}${pad3(index.get(b.to.node)! + 1)}${pad3(type)}${pad3(stereo)}  0  0  0`);
    }
  }
  out.push('M  END');

  if (doc.templates.length) {
    out.push('> <PolymersList>');
    out.push(doc.templates.map((t, i) => `${i}/${t.templateId}/${t.h.toFixed(2)}-${t.w.toFixed(2)}`).join(' '));
  }

  const labels = doc.labels
    .filter((l) => index.has(l.node))
    .map((l) => ({ l, atom: index.get(l.node)! }))
    .sort((a, b) => a.atom - b.atom);
  if (labels.length) {
    out.push('> <TextNode>');
    for (const { l, atom } of labels) {
      const key = l.key ?? deriveKey(l.id);
      const templateId = doc.templates[atom].templateId;
      out.push(`${atom}#${key}#t_${templateId}_${atom}#${runsToDraft(l.runs, key)}`);
    }
    out.push('> </TextNode>');
  }

  // One readable JSON line with everything this editor needs. PolymersList and TextNode above stay
  // exactly as Chemotion's Ketcher path reads them; this block only adds what they cannot carry.
  if (doc.templates.length) {
    const labelByAtom = new Map(labels.map(({ l, atom }) => [atom, l]));
    out.push('> <SurfaceChemistry>');
    out.push(JSON.stringify({
      v: 2,
      shapes: doc.templates.map((t, atom) => {
        const l = labelByAtom.get(atom);
        return l ? { atom, template: t.templateId, h: r4(t.h), w: r4(t.w), label: labelJson(l, l.key ?? deriveKey(l.id)) } : { atom, template: t.templateId, h: r4(t.h), w: r4(t.w) };
      }),
      bonds: bonds.map((b, bond) => ({ bond, type: b.type, from: r4v(b.from.anchor), to: r4v(b.to.anchor) })),
    }));
  }

  out.push('$$$$', '');
  return out.join('\n');
}
