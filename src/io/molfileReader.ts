import type { Catalog } from '../catalog/catalog';
import { bondTypeFromV2000, bondTypeFromV3000 } from '../model/bondTypes';
import { isKeptAlias } from '../model/alias';
import { isShapeSymbol } from '../model/elements';
import type { Bond, BondEnd, Doc, Label, MolAtom, Molecule, TemplateNode, TextRun, Vec } from '../model/types';
import { defaultLabelOffset } from '../model/types';
import { mapSGroup, sgroupAtoms, sgroupParents } from '../model/sgroups';
import { newId as defaultId } from '../model/ids';
import { checkCtab, parseCtab } from './ctabReader';
import type { Ctab } from './ctabReader';
import { parseLabelContent } from './richText';

const BEAD = 95;
const SURFACE = 96;
const ALIAS = /^t_\d+(?:_\d+)?$/;

/**
 * Template reference taken from PolymersList or an alias; size is [h, w]. named = the atom number an old-style
 * entry ("0", "1s") starts with; only used to check a mixed file, old lists are assigned by order.
 */
interface Entry { index?: number; templateId: number; size?: [number, number]; named?: number }

const emptyDoc = (): Doc => ({ templates: [], bonds: [], labels: [] });
const isInt = (s: string | undefined) => s !== undefined && /^\d+$/.test(s.trim());

function parseSize(s: string | undefined): [number, number] | undefined {
  const m = s?.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
  return m ? [Number(m[1]), Number(m[2])] : undefined;
}

// Mirrors getTemplateType / parsePolymerEntryByAtomIndex in Chemotion's InitializeAndParseKetcher.js.
function parseEntry(token: string): Entry {
  const parts = token.split('/');
  const named = /^(\d+)s?$/.exec(parts[0])?.[1];
  const at = named === undefined ? {} : { named: Number(named) };
  if (token.includes('s')) return { templateId: SURFACE, size: parseSize(parts[1]), ...at };
  if (parts.length === 1) return { templateId: BEAD, ...at };
  if (parts.length >= 3 && isInt(parts[0]) && isInt(parts[1])) {
    return { index: Number(parts[0]), templateId: Number(parts[1]), size: parseSize(parts[2]) };
  }
  return { templateId: Number(parts[1]), size: parseSize(parts[2]), ...at };
}

/**
 * Lines of a `> <Name>` block, up to the next `> <` header or `$$$$`. A block before `M  END` (older files)
 * also ends at the next property line or at `M  END`.
 */
function blockLines(lines: string[], name: string): string[] | null {
  const start = lines.findIndex((l) => l.startsWith(`> <${name}>`));
  if (start < 0) return null;
  const inCtab = start < lines.findIndex((l) => l.startsWith('M  END'));
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('> <') || lines[i].startsWith('$$$$') || (inCtab && /^(M  |[AGV]\s+\d)/.test(lines[i]))) break;
    if (lines[i] !== '') out.push(lines[i]);
  }
  return out;
}

interface ScRun { t: string; b?: boolean; i?: boolean; u?: boolean; sub?: boolean; sup?: boolean }
interface ScShape { atom: number; template: number; h: number; w: number; label?: { text: string; runs?: ScRun[]; key?: string; dx: number; dy: number } }
interface ScBlock { shapes: ScShape[]; bonds: { bond: number; from: Vec; to: Vec }[] }

/**
 * Validates the `> <SurfaceChemistry>` v2 block against the CTAB; null (with a warning) if absent or unusable.
 * shapes[] must list exactly the shape atoms (shapeAtoms, ascending) and bonds[] exactly the bonds with a shape end.
 */
function readSurfaceChemistry(block: string[] | null, shapeAtoms: number[], shapeBonds: number[], warnings: string[]): ScBlock | null {
  if (!block?.length) return null;
  const fail = (why: string) => { warnings.push(`SurfaceChemistry block ${why}; using PolymersList/TextNode instead`); return null; };
  // Untrusted JSON from a file: typed as any only for the field-by-field checks below.
  let j: any;
  try { j = JSON.parse(block[0]); } catch { return fail('is not valid JSON'); }
  if (!j || typeof j !== 'object' || j.v !== 2) return fail('has an unknown version');
  const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const vec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 2 && v.every(fin);
  if (!Array.isArray(j.shapes) || j.shapes.length !== shapeAtoms.length) return fail('does not match the atom count');
  if (!Array.isArray(j.bonds) || j.bonds.length !== shapeBonds.length) return fail('does not match the bond count');
  const shapesOk = j.shapes.every((sh: any, i: number) => sh && sh.atom === shapeAtoms[i] && Number.isInteger(sh.template) && fin(sh.h) && sh.h > 0 && fin(sh.w) && sh.w > 0
    && (sh.label === undefined || (sh.label && typeof sh.label.text === 'string' && fin(sh.label.dx) && fin(sh.label.dy)
      && (sh.label.key === undefined || typeof sh.label.key === 'string')
      && (sh.label.runs === undefined || (Array.isArray(sh.label.runs) && sh.label.runs.every((r: any) => r && typeof r.t === 'string'))))));
  if (!shapesOk) return fail('has a malformed shape');
  if (!j.bonds.every((b: any, i: number) => b && b.bond === shapeBonds[i] && vec(b.from) && vec(b.to))) return fail('has a malformed bond');
  return { shapes: j.shapes, bonds: j.bonds };
}

/** The atom indices a SurfaceChemistry block names as shapes, whether or not the block is usable. */
function surfaceChemistryAtoms(block: string[] | null): Set<unknown> {
  try {
    const shapes = JSON.parse(block?.[0] ?? '')?.shapes;
    return new Set(Array.isArray(shapes) ? shapes.map((sh) => sh?.atom) : []);
  } catch { return new Set(); }
}

/**
 * The placeholders (R#, A, Q, ...) of a mixed file that are locked atoms, not shapes: nothing marks them as a
 * shape (isMarked, or an alias such as t_95), and they are connected to an atom that is not a placeholder without
 * going through a shape. The last rule means a molecule never holds only placeholders: without any other atom in
 * the file, they would be read back as beads. An R-group number or an ordinary alias does not change this.
 */
function lockedAtoms({ atoms, bonds, aliases }: Ctab, isMarked: (i: number) => boolean): Set<number> {
  const shapeAlias = new Set(aliases.filter((a) => a.text === undefined || !isKeptAlias(a.text)).map((a) => a.atom));
  const free = (i: number) => atoms[i] !== undefined && atoms[i].symbol !== '' && isShapeSymbol(atoms[i].symbol)
    && !isMarked(i) && !shapeAlias.has(i);
  const links = bonds.map((b) => [b.a1 - 1, b.a2 - 1]).filter((ends) => ends.some(free));
  const locked = new Set<number>();
  const kept = (i: number) => locked.has(i) || (atoms[i] !== undefined && !isShapeSymbol(atoms[i].symbol));
  for (let size = -1; size !== locked.size;) {
    size = locked.size;
    for (const [a, b] of links) {
      if (kept(a) && free(b)) locked.add(b);
      if (kept(b) && free(a)) locked.add(a);
    }
  }
  return locked;
}

// TextNodeMeta is written by Chemotion's Ketcher path next to TextNode; the labels come from TextNode.
const OWN_BLOCKS = new Set(['PolymersList', 'TextNode', 'TextNodeMeta', 'SurfaceChemistry', 'SurfaceEditorLayout']);

/** Reasons the file around the CTAB cannot be kept; they only matter when it holds real atoms. */
function fileReasons(record: string[], c: number, rest: string[]): string[] {
  const reasons: string[] = [];
  if (rest.some((l) => l !== '' && !l.startsWith('$$$$'))) reasons.push('several structures in one file');
  const end = record.findIndex((l) => l.startsWith('M  END'));
  if (end < 0) reasons.push('no M  END');
  // A data block of another program in there would be dropped, or its text read as property lines.
  else if (record.slice(c + 1, end).some((l) => l.startsWith('>') && !OWN_BLOCKS.has(/^> <\/?([^>]*)>/.exec(l)?.[1] ?? ''))) {
    reasons.push('other data before M  END');
  }
  return reasons;
}

/** Lines of the SD data blocks this editor does not own, each from its header up to the next `> <` or `$$$$`. */
function extraBlocks(lines: string[]): string[] {
  const out: string[] = [];
  let keep = false;
  for (let i = lines.findIndex((l) => l.startsWith('M  END')) + 1; i > 0 && i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('$$$$')) break;
    const header = /^>\s*<([^>]*)>/.exec(l);
    // A closing `> </Name>` line belongs to the block it closes.
    if (header && !header[1].startsWith('/')) keep = !OWN_BLOCKS.has(header[1]);
    if (keep) out.push(l);
  }
  return out;
}

/** The chiral flag: V2000 counts line cols 13–15, or the 5th field of the V3000 COUNTS row. */
function chiralFlag(lines: string[], c: number, version: string): 0 | 1 {
  if (version !== '3') return parseInt(lines[c].slice(12, 15), 10) === 1 ? 1 : 0;
  const counts = lines.find((l) => l.startsWith('M  V30 COUNTS '));
  return counts?.slice(14).trim().split(/\s+/)[4] === '1' ? 1 : 0;
}

export function readMolfile(
  text: string,
  catalog: Catalog,
  newId: (prefix: string) => string = defaultId,
): { doc: Doc; warnings: string[]; unsupported: string[]; damaged: string[] } {
  const warnings: string[] = [];
  try {
    return readUnsafe(text, catalog, newId, warnings);
  } catch (e) {
    const reason = `Could not read molfile: ${(e as Error).message}`;
    return { doc: emptyDoc(), warnings: [...warnings, reason], unsupported: [], damaged: [reason] };
  }
}

function readUnsafe(text: string, catalog: Catalog, newId: (p: string) => string, warnings: string[]) {
  const empty = (w: string[], unsupported: string[] = [], damaged: string[] = []) => ({ doc: emptyDoc(), warnings: w, unsupported, damaged });
  if (typeof text !== 'string' || text.trim() === '') return empty(['Empty input']);
  const all = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));
  let lines = all;
  if (/^\$(RXN|RGP|MDL)/.test(lines[0])) return empty(warnings, ['reaction or R-group file']);
  // Standard files have 3 header lines; sample 731 as stored has only 2, so accept the counts line at 2..4.
  const countsRe = /^[\s\d]*\bV([23])000\s*$/;
  const c = [3, 2, 4].find((i) => countsRe.test(lines[i] ?? ''));
  const version = c === undefined ? undefined : countsRe.exec(lines[c])![1];
  if (c === undefined || !version) return empty(['Not a molfile: no V2000/V3000 counts line'], [], ['no V2000/V3000 counts line']);

  // Only the first structure is read: nothing after its $$$$ may be taken for part of it.
  const separator = all.findIndex((l, i) => i > c && l.startsWith('$$$$'));
  const rest = separator < 0 ? [] : all.slice(separator + 1);
  lines = separator < 0 ? all : all.slice(0, separator);
  const ctab = parseCtab(lines, c, version === '3' ? '3' : '2', warnings);
  const { atoms } = ctab;
  const placeholders = atoms.flatMap((a, i) => (isShapeSymbol(a.symbol) ? [i] : []));
  const mixed = placeholders.length < atoms.length;
  const more = rest.some((l) => countsRe.test(l));
  if (more) warnings.push('Only the first structure in the file was read');
  // Older pure-surface files can have their own blocks after $$$$.
  if (!mixed && !more) lines = all;
  // src ties items to the source file; pure-surface docs stay exactly as before (no src).
  const src = (i: number) => (mixed ? { src: i } : {});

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

  // Assign entries to placeholder atoms; indices are absolute atom indices.
  const indexed = entries.every((e) => e.index !== undefined) && entries.length > 0
    && new Set(entries.map((e) => e.index)).size === entries.length;
  const atomEntry = new Map<number, Entry>();
  const orphans: Entry[] = [];
  let byOrder = false;
  if (indexed) {
    entries.forEach((e) => { if (placeholders.includes(e.index!)) atomEntry.set(e.index!, e); else orphans.push(e); });
    orphans.sort((a, b) => a.index! - b.index!);
    // Indexes out of step with the CTAB: pair unmatched placeholders with unmatched entries in order.
    for (const i of placeholders) {
      if (!orphans.length) break;
      if (!atomEntry.has(i)) {
        atomEntry.set(i, orphans.shift()!);
        byOrder = true;
        warnings.push(`PolymersList index does not match atom ${i}; paired by order`);
      }
    }
  } else {
    entries.forEach((e, k) => { if (k < placeholders.length) atomEntry.set(placeholders[k], e); else orphans.push(e); });
    byOrder = entries.some((e, k) => (e.index ?? e.named) !== placeholders[k]);
  }

  // In a file with real atoms a placeholder is a shape only if a PolymersList entry, a legacy alias or the
  // SurfaceChemistry block says so; otherwise it is a locked R# atom, or a query or pseudo atom, which cannot be kept.
  const scBlock = blockLines(lines, 'SurfaceChemistry');
  const scAtoms = surfaceChemistryAtoms(scBlock);
  const locked = mixed ? lockedAtoms(ctab, (i) => atomEntry.has(i) || scAtoms.has(i)) : new Set<number>();
  const shapeAtoms = placeholders.filter((i) => !locked.has(i));
  const isShape = atoms.map((a, i) => isShapeSymbol(a.symbol) && !locked.has(i));
  const { props, unsupported: ctabReasons } = checkCtab(ctab, isShape, warnings);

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

  const nodeByIndex = new Map<number, TemplateNode>();
  const templates: TemplateNode[] = shapeAtoms.map((i) => {
    const t: TemplateNode = { id: newId('t'), x: atoms[i].x, y: atoms[i].y, ...resolve(atomEntry.get(i), `Atom ${i}`), ...src(i) };
    nodeByIndex.set(i, t);
    return t;
  });
  // A bond belongs to the SurfaceChemistry block unless both ends are real (or locked R#) atoms.
  const realEnd = (n: number) => n >= 1 && n <= atoms.length && !isShape[n - 1];
  const shapeBonds = ctab.bonds.flatMap((b) => (realEnd(b.a1) && realEnd(b.a2) ? [] : [b.index]));
  // Our own block, when present and matching the CTAB, is the source of truth for shapes, labels and anchors.
  const sc = readSurfaceChemistry(scBlock, shapeAtoms, shapeBonds, warnings);
  const unsupported = [...(mixed ? fileReasons(lines, c, rest) : []), ...ctabReasons];
  // Pairing by order could turn a query atom or a real R-group site into a shape.
  if (mixed && (orphans.length || (byOrder && !sc))) unsupported.push('PolymersList that does not match the atoms');
  if (mixed && !sc) {
    // An unusable block may have named a locked atom as a shape.
    for (const i of scBlock?.length ? placeholders : shapeAtoms) {
      const reason = `atom ${atoms[i].symbol}`;
      if (!atomEntry.has(i) && !unsupported.includes(reason)) unsupported.push(reason);
    }
  }
  sc?.shapes.forEach((sh) => { Object.assign(nodeByIndex.get(sh.atom)!, { templateId: sh.template, h: sh.h, w: sh.w }); });
  const scBonds = new Map(sc?.bonds.map((b) => [b.bond, b]));
  // Entries without a CTAB atom still become shapes, stacked below the origin, and keep their
  // PolymersList index. (A mixed file with such entries is protected.)
  orphans.forEach((e, k) => {
    const t: TemplateNode = { id: newId('t'), x: 0, y: -2 * k, ...resolve(e, `PolymersList entry ${e.index ?? k}`) };
    warnings.push(`PolymersList entry ${e.index ?? k} has no CTAB atom; placed at (0, ${-2 * k})`);
    templates.push(t);
    if (!mixed && e.index !== undefined && !nodeByIndex.has(e.index)) nodeByIndex.set(e.index, t);
  });

  // Molecules: connected components of real atoms over atom–atom bonds and S-groups, in order of first atom.
  const parent = atoms.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (const b of ctab.bonds) if (realEnd(b.a1) && realEnd(b.a2)) parent[root(b.a1 - 1)] = root(b.a2 - 1);
  const groupById = new Map(ctab.sgroups.map((g) => [g.id, g]));
  for (const g of unsupported.length ? [] : ctab.sgroups) {
    const [first, ...others] = [g, ...sgroupParents(g).map((id) => groupById.get(id)!)].flatMap(sgroupAtoms);
    for (const i of others) parent[root(i)] = root(first);
  }
  // Atoms that refer to each other (ATTCHORD, ENDPTS, LINKNODE) are one molecule, so they are kept and deleted together.
  const bondAtoms = new Map(ctab.bonds.map((b) => [b.index, b.a1 - 1]));
  const joined = [
    ...[...ctab.order].map(([i, order]) => [i, ...order.map((o) => o.atom)]),
    ...[...ctab.ends].map(([i, ends]) => [bondAtoms.get(i) ?? ends[0], ...ends]),
    ...ctab.links.map((l) => l.atoms),
  ];
  for (const [first, ...others] of unsupported.length ? [] : joined) for (const i of others) parent[root(i)] = root(first);
  const molOf = new Map<number, Molecule>();
  const atomById: string[] = [];
  // Files where an alias on a real atom has no text, or an atom has two, are protected.
  const aliasOf = new Map(ctab.aliases.map((a) => [a.atom, a.text]));
  const molecules: Molecule[] = [];
  atoms.forEach((a, i) => {
    if (isShape[i]) return;
    let m = molOf.get(root(i));
    if (!m) { m = { id: newId('m'), atoms: [], bonds: [], props: [] }; molOf.set(root(i), m); molecules.push(m); }
    const atom: MolAtom = { id: newId('a'), symbol: a.symbol, x: a.x, y: a.y, z: a.z, charge: a.charge, src: i, tail: a.tail };
    const alias = aliasOf.get(i);
    if (alias !== undefined) atom.alias = alias;
    const list = ctab.lists.get(i);
    if (list) atom.list = { not: list.not, symbols: [...list.symbols] };
    const smarts = ctab.smarts.get(i);
    if (smarts !== undefined) atom.smarts = smarts;
    atomById[i] = atom.id;
    m.atoms.push(atom);
  });
  // Files with a reference to a shape are protected, so every referred atom has an id unless the file is unsupported.
  for (const [i, order] of unsupported.length ? [] : ctab.order) {
    molOf.get(root(i))!.atoms.find((a) => a.id === atomById[i])!.order = order.map((o) => ({ atom: atomById[o.atom], name: o.name }));
  }
  // checkCtab keeps only props on atoms that are not shapes.
  for (const p of props) molOf.get(root(p.atom))!.props.push({ kind: p.kind, atom: atomById[p.atom], value: p.value });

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
  ctab.bonds.forEach((b) => {
    const i = b.index;
    if (!(b.a1 >= 1 && b.a1 <= atoms.length && b.a2 >= 1 && b.a2 <= atoms.length)) {
      warnings.push(`Bond ${i + 1} references a missing atom and was skipped`); return;
    }
    if (realEnd(b.a1) && realEnd(b.a2)) {
      const ends = unsupported.length ? undefined : ctab.ends.get(i);
      molOf.get(root(b.a1 - 1))!.bonds.push({
        id: newId('mb'), a: atomById[b.a1 - 1], b: atomById[b.a2 - 1], code: b.type, stereo: b.stereo, src: i, tail: b.tail,
        ...(ends && { ends: ends.map((n) => atomById[n]) }),
      });
      return;
    }
    const scBond = scBonds.get(i);
    const entry = scBond ? [i, scBond.from, scBond.to] : layoutBonds.find((x) => Array.isArray(x) && x[0] === i) as unknown[] | undefined;
    // An atom end always sits on the atom centre.
    const end = (n: number, anchor: unknown): BondEnd => (isShape[n - 1]
      ? { node: nodeByIndex.get(n - 1)!.id, anchor: entry && isVec(anchor) ? [anchor[0], anchor[1]] : [0, 0] }
      : { node: atomById[n - 1], anchor: [0, 0] });
    const mapped = version === '3' ? bondTypeFromV3000(b.type, b.stereo) : bondTypeFromV2000(b.type, b.stereo);
    if (mapped === null) warnings.push(`Bond ${i + 1} has unknown type ${b.type}/${b.stereo}; read as single`);
    bonds.push({ id: newId('b'), type: mapped ?? 'single', from: end(b.a1, entry?.[1]), to: end(b.a2, entry?.[2]), ...src(i) });
  });

  const labels: Label[] = [];
  const offsets = new Map<number, Vec>();
  for (const x of layoutLabels) {
    if (Array.isArray(x) && typeof x[0] === 'number' && isVec(x[1])) offsets.set(x[0], [x[1][0], x[1][1]]);
  }
  if (sc) {
    sc.shapes.forEach((sh) => {
      if (!sh.label) return;
      const runs: TextRun[] = sh.label.runs
        ? sh.label.runs.filter((r) => r.t).map((r) => ({ text: r.t, ...(r.b && { bold: true as const }), ...(r.i && { italic: true as const }),
          ...(r.u && { underline: true as const }), ...(r.sub && { sub: true as const }), ...(r.sup && { sup: true as const }) }))
        : (sh.label.text ? [{ text: sh.label.text }] : []);
      if (!runs.length) return;
      const label: Label = { id: newId('l'), node: nodeByIndex.get(sh.atom)!.id, offset: [sh.label.dx, sh.label.dy], runs };
      if (sh.label.key) label.key = sh.label.key;
      labels.push(label);
    });
  }
  const shapeByOrdinal = (n: number) => nodeByIndex.get(mixed ? shapeAtoms[n] : n);
  for (const line of sc ? [] : blockLines(lines, 'TextNode') ?? []) {
    const p = line.split('#');
    // 4-field: idx#key#alias#content; 3-field: idx#alias#content.
    const threeField = p.length >= 3 && ALIAS.test(p[1]);
    if (!threeField && !(p.length >= 4 && ALIAS.test(p[2]))) { warnings.push(`Unparseable TextNode line: ${line.slice(0, 40)}`); continue; }
    // The index and the alias's last number are the shape's ordinal among shapes (atom order), not an atom index.
    const alias = (threeField ? p[1] : p[2]).split('_')[2];
    let idx = isInt(p[0]) ? Number(p[0]) : NaN;
    if (alias !== undefined && Number(alias) !== idx) {
      if (!Number.isNaN(idx)) warnings.push(`TextNode ${idx} has alias ${threeField ? p[1] : p[2]}; using shape ${alias}`);
      idx = Number(alias);
    }
    const node = Number.isNaN(idx) ? undefined : shapeByOrdinal(idx);
    if (!node) { warnings.push(`TextNode refers to missing atom ${p[0]}`); continue; }
    const content = parseLabelContent(p.slice(threeField ? 2 : 3).join('#'));
    if (!content.runs.length) continue;
    const key = content.key ?? (threeField ? undefined : p[1] || undefined);
    const label: Label = { id: newId('l'), node: node.id, offset: offsets.get(idx) ?? defaultLabelOffset(node), runs: content.runs };
    if (key) label.key = key;
    labels.push(label);
  }

  const doc: Doc = { templates, bonds, labels };
  if (molecules.length) { doc.molecules = molecules; doc.source = { version: version === '3' ? 3000 : 2000, chiral: chiralFlag(lines, c, version) }; }
  // Files with a group on a shape are protected, so every atom has an id unless the file is unsupported.
  if (molecules.length && ctab.stereo.length) doc.stereo = ctab.stereo.map((g) => ({ ...g, atoms: g.atoms.map((i) => atomById[i]).filter(Boolean) }));
  if (ctab.sgroups.length && !unsupported.length) {
    const bondIds = new Map([...molecules.flatMap((m) => m.bonds), ...bonds].map((b) => [b.src!, b.id]));
    const groupIds = new Map(ctab.sgroups.map((g) => [g.id, newId('g')]));
    doc.sgroups = ctab.sgroups.map((g) => mapSGroup<number, string>(g, {
      atom: (i) => atomById[i], bond: (i) => bondIds.get(i), group: (id) => groupIds.get(id)!,
    }));
  }
  if (ctab.links.length && !unsupported.length) doc.links = ctab.links.map((l) => ({ min: l.min, max: l.max, atoms: l.atoms.map((i) => atomById[i]) }));
  const sdExtra = extraBlocks(lines);
  if (sdExtra.length) doc.sdExtra = sdExtra;
  return { doc, warnings, unsupported, damaged: ctab.damage };
}
