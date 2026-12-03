import { isKeptAlias } from '../model/alias';
import { isAtomSymbol, isElement, isShapeSymbol, LOCKED_R, symbolList } from '../model/elements';
import { sgroupAtoms, sgroupBonds, SGROUP_FIELDS, sgroupParents } from '../model/sgroups';
import type { SGroupFieldKind } from '../model/sgroups';
import type { Bond, Doc, DocSource, Label, LinkNode, Molecule, SGroup, SGroupField, StereoGroup, TemplateNode, Vec } from '../model/types';
import { areKeptSGroups } from './sgroupFormat';

/** Version 2 added molecules, source (CTAB version, optional chiral flag) and sdExtra; version 1 files (surface only) are still read. */
export interface NativeDoc {
  format: 'surface-chemistry-editor';
  version: 2;
  templates: TemplateNode[];
  bonds: Bond[];
  labels: Label[];
  molecules?: Molecule[];
  stereo?: StereoGroup[];
  sgroups?: SGroup[];
  links?: LinkNode[];
  source?: DocSource;
  sdExtra?: string[];
}

const copyVec = (v: Vec): Vec => [v[0], v[1]];

const copyMolecule = (m: Molecule): Molecule => ({
  id: m.id,
  atoms: m.atoms.map((a) => ({
    ...a, ...(a.list && { list: { not: a.list.not, symbols: [...a.list.symbols] } }), ...(a.order && { order: a.order.map((o) => ({ ...o })) }),
  })),
  bonds: m.bonds.map((b) => ({ ...b, ...(b.ends && { ends: [...b.ends] }) })),
  props: m.props.map((p) => ({ ...p })),
});

const copySGroup = (g: SGroup): SGroup => ({
  ...g, fields: g.fields.map((f) => ({ ...f, ...(f.atoms && { atoms: [...f.atoms] }), ...(f.bonds && { bonds: [...f.bonds] }), ...(f.at && { at: [...f.at] }) })),
});

export function toNative(doc: Doc): NativeDoc {
  return {
    format: 'surface-chemistry-editor',
    version: 2,
    templates: doc.templates.map((t) => ({ ...t })),
    bonds: doc.bonds.map((b) => ({
      ...b,
      from: { node: b.from.node, anchor: copyVec(b.from.anchor) },
      to: { node: b.to.node, anchor: copyVec(b.to.anchor) },
    })),
    labels: doc.labels.map((l) => ({ ...l, offset: copyVec(l.offset), runs: l.runs.map((r) => ({ ...r })) })),
    // Optional fields stay absent on pure-surface docs, so they round-trip unchanged.
    ...(doc.molecules && { molecules: doc.molecules.map(copyMolecule) }),
    ...(doc.stereo && { stereo: doc.stereo.map((g) => ({ ...g, atoms: [...g.atoms] })) }),
    ...(doc.sgroups && { sgroups: doc.sgroups.map(copySGroup) }),
    ...(doc.links && { links: doc.links.map((l) => ({ ...l, atoms: [...l.atoms] })) }),
    ...(doc.source && { source: { version: doc.source.version, ...(doc.source.chiral !== undefined && { chiral: doc.source.chiral }) } }),
    ...(doc.sdExtra && { sdExtra: [...doc.sdExtra] }),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const PROP_KINDS = new Set<unknown>(['CHG', 'RAD', 'ISO', 'RBC', 'SUB', 'UNS', 'APO', 'RGP']);
/** src is absent on items a merge added (they are new to the file). */
const isSrc = (v: unknown) => v === undefined || isInt(v);
/** A V3000 list entry that cannot end the list or run into the next one. */
const isName = (v: unknown): v is string => isStr(v) && /^[^\s()"]+$/.test(v);
const isIdList = (v: unknown, ids: Set<string>): v is string[] => Array.isArray(v) && v.length > 0 && v.every((id) => isStr(id) && ids.has(id));

/**
 * A symbol the doc's CTAB version can hold: V2000 has 3 columns for it and lists in M  ALS (an L atom has one, no
 * other atom does); V3000 writes lists as the symbol and has no M  ALS. Custom queries (M  MRV) are V2000 only,
 * attachment orders (ATTCHORD) V3000 only.
 */
function validQuery(a: Record<string, unknown>, version: 2000 | 3000, ids: Set<string>): boolean {
  const symbol = a.symbol as string;
  const list = a.list;
  const listOk = version === 2000
    ? (symbol === 'L') === (list !== undefined) && (list === undefined || (isObj(list) && typeof list.not === 'boolean'
      && Array.isArray(list.symbols) && list.symbols.length > 0 && list.symbols.every((s) => isStr(s) && isElement(s)) && Object.keys(list).length === 2))
    : list === undefined && symbol !== 'L';
  return (isShapeSymbol(symbol) || isAtomSymbol(symbol)) && listOk
    && (version === 3000 || (symbol.length <= 3 && symbolList(symbol) === null))
    && (a.smarts === undefined || (version === 2000 && isStr(a.smarts) && /^\S(?:[^\r\n]*\S)?$/.test(a.smarts)))
    && (a.order === undefined || (version === 3000 && Array.isArray(a.order) && a.order.length > 0
      && a.order.every((o) => isObj(o) && isStr(o.atom) && ids.has(o.atom) && isName(o.name) && Object.keys(o).length === 2)));
}

/**
 * Every placeholder atom (R#, A, Q, ...) is bonded, directly or through other placeholders, to an atom that is
 * not one: a molfile would read any other placeholder back as a shape.
 */
function placeholdersLocked(m: Molecule): boolean {
  const reached = new Set(m.atoms.filter((a) => !isShapeSymbol(a.symbol)).map((a) => a.id));
  for (let size = -1; size !== reached.size;) {
    size = reached.size;
    for (const b of m.bonds) if (reached.has(b.a) || reached.has(b.b)) { reached.add(b.a); reached.add(b.b); }
  }
  return m.atoms.every((a) => reached.has(a.id));
}

function validMolecule(m: unknown, version: 2000 | 3000): m is Molecule {
  if (!isObj(m) || !isStr(m.id) || !Array.isArray(m.atoms) || !Array.isArray(m.bonds) || !Array.isArray(m.props)) return false;
  const ids = new Set((m.atoms as unknown[]).flatMap((a) => (isObj(a) && isStr(a.id) ? [a.id] : [])));
  for (const a of m.atoms as unknown[]) {
    if (!isObj(a) || !isStr(a.id) || !isStr(a.symbol) || a.symbol === '' || !isInt(a.charge) || !isNum(a.x) || !isNum(a.y) || !isNum(a.z) || !isSrc(a.src) || !isStr(a.tail)
      || (a.alias !== undefined && !(isStr(a.alias) && isKeptAlias(a.alias))) || !validQuery(a, version, ids)) return false;
  }
  if (ids.size !== m.atoms.length || !placeholdersLocked(m as unknown as Molecule)) return false;
  const symbolOf = new Map((m.atoms as { id: string; symbol: string }[]).map((a) => [a.id, a.symbol]));
  return (m.bonds as unknown[]).every((b) => isObj(b) && isStr(b.id) && isStr(b.a) && isStr(b.b) && ids.has(b.a) && ids.has(b.b)
    && isInt(b.code) && isInt(b.stereo) && isSrc(b.src) && isStr(b.tail) && (b.ends === undefined || (version === 3000 && isIdList(b.ends, ids))))
    // An R-group number belongs only on a locked R#.
    && (m.props as unknown[]).every((p) => isObj(p) && PROP_KINDS.has(p.kind) && isStr(p.atom) && ids.has(p.atom) && isInt(p.value)
      && (p.kind !== 'RGP' || symbolOf.get(p.atom) === LOCKED_R));
}

/** Link nodes (V3000 only): pairs of atoms of one molecule. */
function validLinks(raw: { links?: unknown; molecules?: Molecule[]; source?: DocSource }): boolean {
  if (raw.links === undefined) return true;
  const moleculeOf = new Map((raw.molecules ?? []).flatMap((m) => m.atoms.map((a) => [a.id, m.id])));
  return Array.isArray(raw.links) && raw.source?.version === 3000 && raw.links.every((l) => isObj(l) && isInt(l.min) && isInt(l.max)
    && (l.min as number) >= 0 && (l.max as number) >= 0 && Object.keys(l).length === 3
    && isIdList(l.atoms, new Set(moleculeOf.keys())) && l.atoms.length % 2 === 0
    && new Set(l.atoms.map((id) => moleculeOf.get(id))).size === 1);
}

/** Every group is named once and every atom is a molecule's and in one group; only V3000 can store groups. */
function validStereo(raw: { stereo?: unknown; molecules?: Molecule[]; source?: DocSource }): boolean {
  if (raw.stereo === undefined) return true;
  if (!Array.isArray(raw.stereo) || raw.source?.version !== 3000) return false;
  const free = new Set((raw.molecules ?? []).flatMap((m) => m.atoms.map((a) => a.id)));
  const names = new Set<string>();
  return (raw.stereo as unknown[]).every((g) => {
    if (!isObj(g) || !Array.isArray(g.atoms) || g.atoms.length === 0) return false;
    const numbered = (g.kind === 'RAC' || g.kind === 'REL') && isInt(g.group) && (g.group as number) > 0;
    const name = `${g.kind}${g.group ?? ''}`;
    if (!(numbered || (g.kind === 'ABS' && g.group === undefined)) || names.has(name)) return false;
    names.add(name);
    return g.atoms.every((id) => free.delete(id as string));
  });
}

const FIELD_CONTENT: Record<SGroupFieldKind, (f: SGroupField) => (keyof SGroupField)[]> = {
  atoms: () => ['atoms'], bonds: () => ['bonds'], bond: () => ['bonds', 'text'], attachment: () => ['atoms', 'text'],
  parent: () => ['parent'], bracket: () => ['at'], position: (f) => (f.at ? ['at', 'text'] : ['text']),
  pair: () => ['text'], text: () => ['text'], mark: () => [],
};
const FIELD_SIZES: Partial<Record<SGroupFieldKind, number[]>> = { bond: [1], attachment: [1, 2], bracket: [4], position: [2] };

/** A field has what its tag needs, in the right amount, and nothing else. */
function validSGroupField(f: unknown, version: 2000 | 3000): f is SGroupField {
  if (!isObj(f) || !isStr(f.tag)) return false;
  const kind = SGROUP_FIELDS[version].get(f.tag);
  if (!kind) return false;
  const content = FIELD_CONTENT[kind](f as unknown as SGroupField);
  const lists = [f.atoms, f.bonds, f.at].filter((v) => v !== undefined);
  return Object.keys(f).length === content.length + 1 && content.every((key) => f[key] !== undefined)
    && [f.atoms, f.bonds].every((v) => v === undefined || (Array.isArray(v) && v.length > 0 && v.every(isStr)))
    && (f.at === undefined || (Array.isArray(f.at) && f.at.every(isNum)))
    && (f.text === undefined || isStr(f.text)) && (f.parent === undefined || isStr(f.parent))
    && (!FIELD_SIZES[kind] || lists.every((v) => FIELD_SIZES[kind]!.includes((v as unknown[]).length)));
}

/** Every group has the fields of the doc's CTAB version and, with its parent, the atoms of one molecule. */
function validSGroups(raw: { sgroups?: unknown; molecules?: Molecule[]; bonds: Bond[]; source?: DocSource }): boolean {
  if (raw.sgroups === undefined) return true;
  const version = raw.source?.version ?? 2000;
  const molecules = raw.molecules ?? [];
  if (!Array.isArray(raw.sgroups) || !raw.sgroups.every((g) => isObj(g) && isStr(g.id) && isStr(g.type)
    && (g.ext === undefined || (isInt(g.ext) && g.ext >= 0)) && Array.isArray(g.fields) && g.fields.every((f) => validSGroupField(f, version)))) return false;
  const groups = raw.sgroups as SGroup[];
  if (!areKeptSGroups(groups)) return false;
  const moleculeOf = new Map(molecules.flatMap((m) => m.atoms.map((a) => [a.id, m])));
  const atoms = new Map(groups.map((g) => [g.id, sgroupAtoms(g)]));
  const bonds = new Set([...molecules.flatMap((m) => m.bonds), ...raw.bonds].map((b) => b.id));
  return groups.every((g) => {
    const owners = new Set([g.id, ...sgroupParents(g)].flatMap((id) => atoms.get(id)!).map((a) => moleculeOf.get(a)));
    return owners.size === 1 && !owners.has(undefined) && sgroupBonds(g).every((b) => bonds.has(b));
  });
}

export function fromNative(json: unknown): Doc {
  const raw = json as Partial<Omit<NativeDoc, 'version'>> & { version?: unknown } | null;
  if (!raw || typeof raw !== 'object' || raw.format !== 'surface-chemistry-editor' || (raw.version !== 1 && raw.version !== 2)
    || !Array.isArray(raw.templates) || !Array.isArray(raw.bonds) || !Array.isArray(raw.labels)
    || (raw.molecules !== undefined && !(Array.isArray(raw.molecules)
      && raw.molecules.every((m) => validMolecule(m, (raw.source as DocSource | undefined)?.version === 3000 ? 3000 : 2000))))
    || (raw.source !== undefined && !(isObj(raw.source) && (raw.source.version === 2000 || raw.source.version === 3000)
      && (raw.source.chiral === undefined || raw.source.chiral === 0 || raw.source.chiral === 1)))
    // V3000 has no aliases.
    || (raw.source?.version === 3000 && raw.molecules?.some((m) => m.atoms.some((a) => a.alias !== undefined)))
    || !validStereo(raw)
    || !validSGroups({ ...raw, bonds: raw.bonds })
    || !validLinks(raw)
    || (raw.sdExtra !== undefined && !(Array.isArray(raw.sdExtra) && raw.sdExtra.every(isStr)))) {
    throw new Error('Unsupported format');
  }
  const { format: _f, version: _v, ...doc } = toNative({
    templates: raw.templates, bonds: raw.bonds, labels: raw.labels,
    molecules: raw.molecules, stereo: raw.stereo, sgroups: raw.sgroups, links: raw.links, source: raw.source, sdExtra: raw.sdExtra,
  });
  return doc;
}
