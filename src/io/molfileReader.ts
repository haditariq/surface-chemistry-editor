import type { Catalog } from '../catalog/catalog';
import { bondTypeFromV2000, bondTypeFromV3000 } from '../model/bondTypes';
import type { Bond, Doc, Label, TemplateNode, TextRun, Vec } from '../model/types';
import { defaultLabelOffset } from '../model/types';
import { newId as defaultId } from '../model/ids';
import { parseLabelContent } from './richText';

const BEAD = 95;
const SURFACE = 96;
const ALIAS = /^t_\d+(?:_\d+)?$/;

interface AtomRec { x: number; y: number; symbol: string }
interface BondRec { a1: number; a2: number; type: number; stereo: number }
/** Template reference taken from PolymersList or an alias; size is [h, w]. */
interface Entry { index?: number; templateId: number; size?: [number, number] }

const emptyDoc = (): Doc => ({ templates: [], bonds: [], labels: [] });
const num = (s: string | undefined): number => (s === undefined || s.trim() === '' ? NaN : Number(s));
const isInt = (s: string | undefined) => s !== undefined && /^\d+$/.test(s.trim());

function parseSize(s: string | undefined): [number, number] | undefined {
  const m = s?.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
  return m ? [Number(m[1]), Number(m[2])] : undefined;
}

// Mirrors getTemplateType / parsePolymerEntryByAtomIndex in Chemotion's InitializeAndParseKetcher.js.
function parseEntry(token: string): Entry {
  const parts = token.split('/');
  if (token.includes('s')) return { templateId: SURFACE, size: parseSize(parts[1]) };
  if (parts.length === 1) return { templateId: BEAD };
  if (parts.length >= 3 && isInt(parts[0]) && isInt(parts[1])) {
    return { index: Number(parts[0]), templateId: Number(parts[1]), size: parseSize(parts[2]) };
  }
  return { templateId: Number(parts[1]), size: parseSize(parts[2]) };
}

/** Lines of a `> <Name>` block, up to the next `> <` header or `$$$$`. */
function blockLines(lines: string[], name: string): string[] | null {
  const start = lines.findIndex((l) => l.startsWith(`> <${name}>`));
  if (start < 0) return null;
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('> <') || lines[i].startsWith('$$$$')) break;
    if (lines[i] !== '') out.push(lines[i]);
  }
  return out;
}

function parseV2000(lines: string[], c: number, warnings: string[]): { atoms: AtomRec[]; bonds: BondRec[]; end: number } {
  const counts = lines[c];
  const na = parseInt(counts.slice(0, 3), 10);
  const nb = parseInt(counts.slice(3, 6), 10);
  if (!(na >= 0) || !(nb >= 0)) throw new Error('bad counts line');
  const atoms: AtomRec[] = [];
  for (let i = 0; i < na; i++) {
    const line = lines[c + 1 + i];
    if (line === undefined) { warnings.push('CTAB truncated: fewer atom lines than declared'); break; }
    let x = num(line.slice(0, 10));
    let y = num(line.slice(10, 20));
    if (Number.isNaN(x) || Number.isNaN(y)) {
      const f = line.trim().split(/\s+/);
      x = num(f[0]); y = num(f[1]);
    }
    if (Number.isNaN(x) || Number.isNaN(y)) { warnings.push(`Atom ${i + 1} has no usable coordinates`); x = 0; y = 0; }
    const symbol = (line.length > 31 ? line.slice(31, 34) : (line.trim().split(/\s+/)[3] ?? '')).trim();
    atoms.push({ x, y, symbol });
  }
  const bonds: BondRec[] = [];
  for (let i = 0; i < nb; i++) {
    const line = lines[c + 1 + na + i];
    if (line === undefined) { warnings.push('CTAB truncated: fewer bond lines than declared'); break; }
    let f = [num(line.slice(0, 3)), num(line.slice(3, 6)), num(line.slice(6, 9)), num(line.slice(9, 12))];
    if (f.slice(0, 3).some(Number.isNaN)) f = line.trim().split(/\s+/).slice(0, 4).map(num);
    if (f.slice(0, 3).some(Number.isNaN)) { warnings.push(`Bond ${i + 1} is malformed and was skipped`); continue; }
    bonds.push({ a1: f[0], a2: f[1], type: f[2], stereo: Number.isNaN(f[3]) ? 0 : f[3] });
  }
  return { atoms, bonds, end: c + 1 + na + nb };
}

function parseV3000(lines: string[], c: number, warnings: string[]): { atoms: AtomRec[]; bonds: BondRec[]; end: number } {
  // Join "-" continuation lines, then collect the ATOM and BOND sections.
  const rows: string[] = [];
  let end = lines.findIndex((l) => l.startsWith('M  END'));
  if (end < 0) end = lines.length;
  let carry = '';
  for (let i = c + 1; i < end; i++) {
    if (!lines[i].startsWith('M  V30 ')) continue;
    const body = lines[i].slice(7);
    if (body.endsWith('-')) { carry += body.slice(0, -1); continue; }
    rows.push(carry + body);
    carry = '';
  }
  let section = '';
  const atoms: AtomRec[] = [];
  const bonds: BondRec[] = [];
  const atomIds = new Map<number, number>();
  for (const row of rows) {
    const f = row.trim().split(/\s+/);
    if (f[0] === 'BEGIN') { section = f[1]; continue; }
    if (f[0] === 'END') { section = ''; continue; }
    if (section === 'ATOM') {
      const x = num(f[2]); const y = num(f[3]);
      if (Number.isNaN(x) || Number.isNaN(y)) { warnings.push('V3000 atom with unusable coordinates'); }
      atomIds.set(Number(f[0]), atoms.length);
      atoms.push({ x: Number.isNaN(x) ? 0 : x, y: Number.isNaN(y) ? 0 : y, symbol: f[1] ?? '' });
    } else if (section === 'BOND') {
      const cfg = f.find((t) => t.startsWith('CFG='));
      const a1 = atomIds.get(Number(f[2])); const a2 = atomIds.get(Number(f[3]));
      if (a1 === undefined || a2 === undefined || Number.isNaN(num(f[1]))) { warnings.push('V3000 bond is malformed and was skipped'); continue; }
      // BondRec uses 1-based atom numbers; in V3000 stereo carries the CFG value.
      bonds.push({ a1: a1 + 1, a2: a2 + 1, type: Number(f[1]), stereo: cfg ? Number(cfg.slice(4)) : 0 });
    }
  }
  return { atoms, bonds, end };
}

interface ScRun { t: string; b?: boolean; i?: boolean; u?: boolean; sub?: boolean; sup?: boolean }
interface ScShape { atom: number; template: number; h: number; w: number; label?: { text: string; runs?: ScRun[]; key?: string; dx: number; dy: number } }
interface ScBlock { shapes: ScShape[]; bonds: { bond: number; from: Vec; to: Vec }[] }

/** Validates the `> <SurfaceChemistry>` v2 block against the CTAB; null (with a warning) if absent or unusable. */
function readSurfaceChemistry(block: string[] | null, atomCount: number, bondCount: number, warnings: string[]): ScBlock | null {
  if (!block?.length) return null;
  const fail = (why: string) => { warnings.push(`SurfaceChemistry block ${why}; using PolymersList/TextNode instead`); return null; };
  // Untrusted JSON from a file: typed as any only for the field-by-field checks below.
  let j: any;
  try { j = JSON.parse(block[0]); } catch { return fail('is not valid JSON'); }
  if (!j || typeof j !== 'object' || j.v !== 2) return fail('has an unknown version');
  const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const vec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 2 && v.every(fin);
  if (!Array.isArray(j.shapes) || j.shapes.length !== atomCount) return fail('does not match the atom count');
  if (!Array.isArray(j.bonds) || j.bonds.length !== bondCount) return fail('does not match the bond count');
  const shapesOk = j.shapes.every((sh: any, i: number) => sh && sh.atom === i && Number.isInteger(sh.template) && fin(sh.h) && sh.h > 0 && fin(sh.w) && sh.w > 0
    && (sh.label === undefined || (sh.label && typeof sh.label.text === 'string' && fin(sh.label.dx) && fin(sh.label.dy)
      && (sh.label.key === undefined || typeof sh.label.key === 'string')
      && (sh.label.runs === undefined || (Array.isArray(sh.label.runs) && sh.label.runs.every((r: any) => r && typeof r.t === 'string'))))));
  if (!shapesOk) return fail('has a malformed shape');
  if (!j.bonds.every((b: any, i: number) => b && b.bond === i && vec(b.from) && vec(b.to))) return fail('has a malformed bond');
  return { shapes: j.shapes, bonds: j.bonds };
}

export function readMolfile(
  text: string,
  catalog: Catalog,
  newId: (prefix: string) => string = defaultId,
): { doc: Doc; warnings: string[]; foreignAtoms: string[] } {
  const warnings: string[] = [];
  try {
    return { foreignAtoms: [], ...readUnsafe(text, catalog, newId, warnings) };
  } catch (e) {
    return { doc: emptyDoc(), warnings: [...warnings, `Could not read molfile: ${(e as Error).message}`], foreignAtoms: [] };
  }
}

/**
 * Shape placeholders: R# (this editor, Ketcher), A (legacy Ketcher workaround) and the other
 * generic query/pseudo symbols. Anything else is a real chemical atom this editor cannot draw.
 */
const PLACEHOLDER = /^(R#?|R\d+|A|AH|Q|QH|\*|L|LP|Pol|Mod)?$/;

/** Symbols of real chemical atoms; this editor would turn them into beads, so callers must not edit such files. */
export function foreignAtomSymbols(atoms: { symbol: string }[]): string[] {
  return atoms.map((a) => a.symbol).filter((sym) => !PLACEHOLDER.test(sym));
}

function readUnsafe(text: string, catalog: Catalog, newId: (p: string) => string, warnings: string[]) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { doc: emptyDoc(), warnings: ['Empty input'] };
  }
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  // Standard files have 3 header lines; sample 731 as stored has only 2, so accept the counts line at 2..4.
  const countsRe = /^[\s\d]*\bV([23])000\s*$/;
  const c = [3, 2, 4].find((i) => countsRe.test(lines[i] ?? ''));
  const version = c === undefined ? undefined : countsRe.exec(lines[c])![1];
  if (c === undefined || !version) return { doc: emptyDoc(), warnings: ['Not a molfile: no V2000/V3000 counts line'] };

  const ctab = version === '3' ? parseV3000(lines, c, warnings) : parseV2000(lines, c, warnings);
  const { atoms } = ctab;

  // Template entries: PolymersList first, else the legacy "A n" / "t_x_y" alias pairs.
  let entries: Entry[] = [];
  const polymers = blockLines(lines, 'PolymersList');
  if (polymers) {
    entries = polymers.join(' ').split(/\s+/).filter(Boolean).map(parseEntry);
  } else {
    for (let i = 0; i < lines.length - 1; i++) {
      const m = /^A\s+(\d+)$/.exec(lines[i]);
      const a = m && /^t_(\d+)_(\d+)$/.exec(lines[i + 1].trim());
      if (m && a && Number(m[1]) >= 1) entries.push({ index: Number(m[1]) - 1, templateId: Number(a[1]), size: [1, 1] });
    }
  }

  // Assign entries to atoms.
  const indexed = entries.every((e) => e.index !== undefined) && entries.length > 0
    && new Set(entries.map((e) => e.index)).size === entries.length;
  const atomEntry: (Entry | undefined)[] = atoms.map(() => undefined);
  const orphans: Entry[] = [];
  if (indexed) {
    entries.forEach((e) => { if (e.index! < atoms.length) atomEntry[e.index!] = e; else orphans.push(e); });
    orphans.sort((a, b) => a.index! - b.index!);
    // Indexes out of step with the CTAB: pair unmatched atoms with unmatched entries in order.
    for (let i = 0; i < atoms.length && orphans.length; i++) {
      if (!atomEntry[i]) {
        atomEntry[i] = orphans.shift();
        warnings.push(`PolymersList index does not match atom ${i}; paired by order`);
      }
    }
  } else {
    entries.forEach((e, k) => { if (k < atoms.length) atomEntry[k] = e; else orphans.push(e); });
  }

  const resolve = (e: Entry | undefined, label: string): Pick<TemplateNode, 'templateId' | 'w' | 'h'> => {
    if (!e) {
      warnings.push(`${label} has no template; using bead (${BEAD}) at 1x1`);
      return { templateId: BEAD, w: 1, h: 1 };
    }
    const shape = catalog.byId.get(e.templateId);
    if (!shape) warnings.push(`${label}: template ${e.templateId} is not in the catalog`);
    const size = e.size ?? (shape ? [shape.h, shape.w] as [number, number] : [1, 1] as [number, number]);
    return { templateId: e.templateId, h: size[0], w: size[1] };
  };

  const templates: TemplateNode[] = atoms.map((a, i) => ({
    id: newId('t'), x: a.x, y: a.y, ...resolve(atomEntry[i], `Atom ${i}`),
  }));
  // Our own block, when present and matching the CTAB, is the source of truth for shapes, labels and anchors.
  const sc = readSurfaceChemistry(blockLines(lines, 'SurfaceChemistry'), atoms.length, ctab.bonds.length, warnings);
  if (sc) {
    sc.shapes.forEach((sh, i) => { Object.assign(templates[i], { templateId: sh.template, h: sh.h, w: sh.w }); });
  }
  const nodeByIndex = new Map<number, TemplateNode>(templates.map((t, i) => [i, t]));
  // Entries without a CTAB atom still become shapes, stacked below the origin.
  orphans.forEach((e, k) => {
    const t: TemplateNode = { id: newId('t'), x: 0, y: -2 * k, ...resolve(e, `PolymersList entry ${e.index ?? k}`) };
    warnings.push(`PolymersList entry ${e.index ?? k} has no CTAB atom; placed at (0, ${-2 * k})`);
    templates.push(t);
    if (e.index !== undefined && !nodeByIndex.has(e.index)) nodeByIndex.set(e.index, t);
  });

  // Optional layout block.
  let layout: { bonds?: unknown[]; labels?: unknown[] } = {};
  const layoutLines = blockLines(lines, 'SurfaceEditorLayout');
  if (layoutLines?.length) {
    try {
      const parsed = JSON.parse(layoutLines[0]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) layout = parsed;
      else warnings.push('SurfaceEditorLayout has the wrong shape; ignored');
    } catch { warnings.push('SurfaceEditorLayout is not valid JSON; ignored'); }
  }
  const layoutBonds: unknown[] = Array.isArray(layout.bonds) ? layout.bonds : [];
  const layoutLabels: unknown[] = Array.isArray(layout.labels) ? layout.labels : [];
  if ((layout.bonds !== undefined && !Array.isArray(layout.bonds)) || (layout.labels !== undefined && !Array.isArray(layout.labels))) {
    warnings.push('SurfaceEditorLayout bonds/labels must be arrays; ignored');
  }
  const isVec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

  const bonds: Bond[] = [];
  ctab.bonds.forEach((b, i) => {
    const from = templates[b.a1 - 1]; const to = templates[b.a2 - 1];
    if (!from || !to || b.a1 > atoms.length || b.a2 > atoms.length) {
      warnings.push(`Bond ${i + 1} references a missing atom and was skipped`); return;
    }
    const scBond = sc?.bonds[i];
    const entry = scBond ? [i, scBond.from, scBond.to] : layoutBonds.find((x) => Array.isArray(x) && x[0] === i) as unknown[] | undefined;
    bonds.push({
      id: newId('b'),
      type: version === '3' ? bondTypeFromV3000(b.type, b.stereo) : bondTypeFromV2000(b.type, b.stereo),
      from: { node: from.id, anchor: entry && isVec(entry[1]) ? [entry[1][0], entry[1][1]] : [0, 0] },
      to: { node: to.id, anchor: entry && isVec(entry[2]) ? [entry[2][0], entry[2][1]] : [0, 0] },
    });
  });

  const labels: Label[] = [];
  const offsets = new Map<number, Vec>();
  for (const x of layoutLabels) {
    if (Array.isArray(x) && typeof x[0] === 'number' && isVec(x[1])) offsets.set(x[0], [x[1][0], x[1][1]]);
  }
  if (sc) {
    sc.shapes.forEach((sh, i) => {
      if (!sh.label) return;
      const runs: TextRun[] = sh.label.runs
        ? sh.label.runs.filter((r) => r.t).map((r) => ({ text: r.t, ...(r.b && { bold: true as const }), ...(r.i && { italic: true as const }),
          ...(r.u && { underline: true as const }), ...(r.sub && { sub: true as const }), ...(r.sup && { sup: true as const }) }))
        : (sh.label.text ? [{ text: sh.label.text }] : []);
      if (!runs.length) return;
      const label: Label = { id: newId('l'), node: templates[i].id, offset: [sh.label.dx, sh.label.dy], runs };
      if (sh.label.key) label.key = sh.label.key;
      labels.push(label);
    });
  }
  for (const line of sc ? [] : blockLines(lines, 'TextNode') ?? []) {
    const p = line.split('#');
    // 4-field: idx#key#alias#content; 3-field: idx#alias#content.
    const threeField = p.length >= 3 && ALIAS.test(p[1]);
    if (!threeField && !(p.length >= 4 && ALIAS.test(p[2]))) { warnings.push(`Unparseable TextNode line: ${line.slice(0, 40)}`); continue; }
    const idx = Number(p[0]);
    const node = isInt(p[0]) ? nodeByIndex.get(idx) : undefined;
    if (!node) { warnings.push(`TextNode refers to missing atom ${p[0]}`); continue; }
    const content = parseLabelContent(p.slice(threeField ? 2 : 3).join('#'));
    if (!content.runs.length) continue;
    const key = content.key ?? (threeField ? undefined : p[1] || undefined);
    const label: Label = { id: newId('l'), node: node.id, offset: offsets.get(idx) ?? defaultLabelOffset(node), runs: content.runs };
    if (key) label.key = key;
    labels.push(label);
  }

  return { doc: { templates, bonds, labels }, warnings, foreignAtoms: foreignAtomSymbols(atoms) };
}
