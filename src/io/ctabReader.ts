import { isKeptAlias } from '../model/alias';
import { COLUMN_CHARGE, hidesColumns } from '../model/atomColumns';
import { isAtomSymbol, isElement, isShapeSymbol, LOCKED_R } from '../model/elements';
import { sgroupAtoms, sgroupBonds } from '../model/sgroups';
import type { AtomList, MolProp, SGroup, StereoGroup } from '../model/types';
import { areKeptSGroups, readSGroupLine, readSGroupRow } from './sgroupFormat';

/** tail = the untouched rest of the source line (see MolAtom / MolBond). */
export interface CtabAtom { x: number; y: number; z: number; symbol: string; charge: number; tail: string }
/**
 * a1/a2 are 1-based; type/stereo are the raw V2000 type and stereo, or the V3000 type and CFG.
 * index = 0-based position of the bond line in the file, kept when a malformed line before it is skipped.
 */
export interface CtabBond { index: number; a1: number; a2: number; type: number; stereo: number; tail: string }
/** atom is a 0-based atom index. */
export interface CtabProp { kind: MolProp['kind']; atom: number; value: number }
/** A V3000 LINKNODE row; atoms are 0-based atom indices, in pairs. */
export interface CtabLink { min: number; max: number; atoms: number[] }
/** atoms are 0-based atom indices. */
export interface CtabStereo extends Omit<StereoGroup, 'atoms'> { atoms: number[] }
/**
 * A connection table as read, before it is known which placeholders are shapes (see checkCtab).
 * kinds = the V2000 property lines present, even when empty; aliases = the alias lines, with 0-based atom indices
 * (text is undefined when the file ends first); rgroups = the atoms with a V3000 RGROUPS list (index and file id);
 * sgroups refer to atoms and bonds by 0-based index (CtabBond.index). lists and smarts are V2000 (M  ALS, M  MRV SMA);
 * order (ATTCHORD), ends (ENDPTS, by CtabBond.index) and links (LINKNODE) are V3000, all by 0-based atom index.
 * damage = why the table could not be read completely (missing or unreadable rows): editing it would lose atoms
 * or bonds, so such a file is never opened as a drawing.
 */
export interface Ctab {
  atoms: CtabAtom[]; bonds: CtabBond[]; props: CtabProp[];
  kinds: Set<CtabProp['kind']>; aliases: { atom: number; text?: string }[]; rgroups: { atom: number; id: number }[]; stereo: CtabStereo[];
  sgroups: SGroup<number>[]; reasons: Set<string>; damage: string[];
  lists: Map<number, AtomList>; smarts: Map<number, string>;
  order: Map<number, { atom: number; name: string }[]>; ends: Map<number, number[]>; links: CtabLink[];
}

/** The parts of a Ctab only some files have. */
const noQueries = (): Pick<Ctab, 'lists' | 'smarts' | 'order' | 'ends' | 'links'> => ({
  lists: new Map(), smarts: new Map(), order: new Map(), ends: new Map(), links: [],
});

export { isShapeSymbol };

const num = (s: string | undefined): number => (s === undefined || s.trim() === '' ? NaN : Number(s));
const orZero = (n: number) => (Number.isNaN(n) ? 0 : n);
const PROP_KINDS = new Set(['CHG', 'RAD', 'ISO', 'RBC', 'SUB', 'UNS', 'APO']);
const LIST_REASON = 'atom list';
const RGP_REASON = 'property M  RGP';
const MRV_REASON = 'property M  MRV';
const REFERENCE_REASON = 'V3000 reference list';
const LINKNODE_REASON = 'V3000 LINKNODE row';
const V3000_BLOCKS = new Set(['SGROUP', 'COLLECTION', 'RGROUP', 'TEMPLATE']);
/** The V3000 blocks this editor reads; any other block is a reason to protect the file. */
const V3000_FRAMING = new Set(['CTAB', 'ATOM', 'BOND', 'SGROUP']);
const SGROUP_REASON = 'S-group';
/** Any other V2000 line that starts with S belongs to an S-group too; SUB is a query property. */
const isSGroupTag = (tag: string): boolean => (tag.startsWith('S') && tag !== 'SUB') || tag === 'CRS';
const COLLECTION_REASON = 'V3000 COLLECTION block';
/** A V2000 atom or bond row: numbers in fixed columns (the alias text after `A  n` is skipped before this test). */
const TABLE_ROW = /^\s*-?\d+(?:\.\d+)?\s+-?\d/;

/** The (atom number, R-group number) pairs of a well-formed `M  RGP n aaa rrr ...` line (n pairs, no more and no fewer); null otherwise. */
function rgpPairs(line: string): [number, number][] | null {
  const t = line.slice(6).trim().split(/\s+/);
  if (!t.every((s) => /^\d+$/.test(s))) return null;
  const [n, ...pairs] = t.map(Number);
  if (!(n > 0) || pairs.length !== 2 * n || pairs.includes(0)) return null;
  return Array.from({ length: n }, (_, k) => [pairs[2 * k], pairs[2 * k + 1]]);
}

/** A well-formed `M  ALS aaa nnn e sss ...` line: the atom number and its list; null otherwise. */
function alsList(line: string): { atom: number; list: AtomList } | null {
  const [atom, n, flag, ...symbols] = line.slice(6).trim().split(/\s+/);
  if (!/^\d+$/.test(atom) || !/^\d+$/.test(n) || Number(n) !== symbols.length || !(flag === 'T' || flag === 'F')) return null;
  return symbols.length > 0 && symbols.every(isElement) ? { atom: Number(atom), list: { not: flag === 'T', symbols } } : null;
}

/** The `KEY=(...)` lists of a V3000 row's tail, and the tail without the keys in `take`; null if a list is not closed. */
function tailLists(tail: string, take: Set<string>): { lists: { key: string; values: string[] }[]; tail: string } | null {
  const lists: { key: string; values: string[] }[] = [];
  const LIST = /(^| )([A-Za-z]+)=\(([^()]*)\)(?= |$)/g;
  // Parentheses outside a well-formed list: an unclosed or nested one.
  if (/[()]/.test(tail.replace(LIST, '$1'))) return null;
  const rest = tail.replace(LIST, (whole, space: string, key: string, body: string) => {
    lists.push({ key, values: body.trim().split(/\s+/).filter(Boolean) });
    return take.has(key) ? space : whole;
  });
  return { lists, tail: rest.split(' ').filter(Boolean).join(' ') };
}

/** The items of a counted V3000 list `(n a b ...)` of `size`-item entries; null when the count does not match. */
function counted(values: string[], size: number): string[] | null {
  const [n, ...items] = values;
  return /^\d+$/.test(n ?? '') && Number(n) > 0 && Number(n) === items.length && items.length % size === 0 ? items : null;
}

/** A stereo group row of a COLLECTION block; null for any other row and for atoms that are missing or listed twice. */
function stereoGroup(row: string, atomIds: Map<number, number>, used: Set<number>): CtabStereo | null {
  const m = /^MDLV30\/STE(?:(ABS)|(RAC|REL)([1-9]\d*)) ATOMS=\(\s*(\d+(?:\s+\d+)*)\s*\)$/.exec(row.trim());
  if (!m) return null;
  const [n, ...ids] = m[4].split(/\s+/).map(Number);
  const atoms = ids.flatMap((id) => atomIds.get(id) ?? []);
  if (n < 1 || ids.length !== n || atoms.length !== n || new Set(atoms).size !== n || atoms.some((i) => used.has(i))) return null;
  atoms.forEach((i) => used.add(i));
  return m[1] ? { kind: 'ABS', atoms } : { kind: m[2] as 'RAC' | 'REL', group: Number(m[3]), atoms };
}

/** Reads the connection table whose counts line is lines[c]. */
export function parseCtab(lines: string[], c: number, version: '2' | '3', warnings: string[]): Ctab {
  return version === '3' ? parseV3000(lines, c, warnings) : parseV2000(lines, c, warnings);
}

/** The properties on atoms that are not shapes, and the reasons the connection table cannot be kept. */
export function checkCtab(ctab: Ctab, isShape: boolean[], warnings: string[]): { props: CtabProp[]; unsupported: string[] } {
  const reasons = new Set(ctab.reasons);
  const real = (i: number) => ctab.atoms[i] !== undefined && !isShape[i];
  const lockedR = (i: number) => real(i) && ctab.atoms[i].symbol === LOCKED_R;
  // Checked before the entries on shapes are dropped: their line hides the columns too.
  const columns = ctab.atoms.flatMap((a, key) => (real(key) ? [{ key, tail: a.tail }] : []));
  if (hidesColumns(columns, ctab.kinds, ctab.props)) reasons.add('atom columns hidden by M  CHG/RAD/ISO');
  ctab.atoms.forEach((a, i) => {
    if (!isShapeSymbol(a.symbol) && !isAtomSymbol(a.symbol)) reasons.add(`atom ${a.symbol}`);
    else if (a.symbol === 'L' && !ctab.lists.has(i)) reasons.add(LIST_REASON);
  });
  if (!ctab.stereo.every((g) => g.atoms.every(real))) reasons.add(COLLECTION_REASON);
  const bonds = new Map(ctab.bonds.map((b) => [b.index, b]));
  const kept = (i: number) => { const b = bonds.get(i); return b !== undefined && (real(b.a1 - 1) || real(b.a2 - 1)); };
  if (!areKeptSGroups(ctab.sgroups) || !ctab.sgroups.every((g) => sgroupAtoms(g).every(real) && sgroupBonds(g).every(kept))) {
    reasons.add(SGROUP_REASON);
  }
  const aliases = ctab.aliases.filter((a) => real(a.atom));
  if (aliases.some((a) => a.text === undefined || !isKeptAlias(a.text))
    || new Set(aliases.map((a) => a.atom)).size !== aliases.length) reasons.add('alias on a chemical atom');
  // A custom query, an attachment order or a list of bond ends belongs to atoms; a shape loses it.
  if ([...ctab.smarts.keys()].some((i) => !real(i))) reasons.add(MRV_REASON);
  const bondOfAtoms = (i: number) => { const b = bonds.get(i); return b !== undefined && real(b.a1 - 1) && real(b.a2 - 1); };
  if ([...ctab.order].some(([i, order]) => !real(i) || !order.every((o) => real(o.atom)))
    || [...ctab.ends].some(([i, ends]) => !bondOfAtoms(i) || !ends.every(real))) reasons.add(REFERENCE_REASON);
  if (!ctab.links.every((l) => l.atoms.every(real))) reasons.add(LINKNODE_REASON);
  // The R-group numbers of a shape carry no chemistry: dropped with a warning. A locked R# keeps them.
  for (const { atom, id } of ctab.rgroups) {
    if (!real(atom)) warnings.push(`RGROUPS on atom ${id} ignored: not a chemical atom`);
    else if (!lockedR(atom)) reasons.add(REFERENCE_REASON);
  }
  if (ctab.props.some((p) => p.kind === 'RGP' && (ctab.atoms[p.atom] === undefined || (real(p.atom) && !lockedR(p.atom))))) reasons.add(RGP_REASON);
  // A property on a shape (or a missing atom) carries no chemistry: drop it with a warning.
  const props = ctab.props.filter((p) => {
    if (!real(p.atom)) warnings.push(`M  ${p.kind} on atom ${p.atom + 1} ignored: not a chemical atom`);
    return real(p.atom);
  });
  return { props, unsupported: [...reasons] };
}

function parseV2000(lines: string[], c: number, warnings: string[]): Ctab {
  const reasons = new Set<string>();
  const counts = lines[c];
  const na = parseInt(counts.slice(0, 3), 10);
  const nb = parseInt(counts.slice(3, 6), 10);
  if (!(na >= 0) || !(nb >= 0)) throw new Error('bad counts line');
  // Ketcher writes the number of M  ALS lists here; any other number means the old list block.
  const listCount = orZero(parseInt(counts.slice(6, 9), 10));
  const damage = new Set<string>();
  const atoms: CtabAtom[] = [];
  for (let i = 0; i < na; i++) {
    const line = lines[c + 1 + i];
    if (line === undefined) { warnings.push('CTAB truncated: fewer atom lines than declared'); damage.add('fewer atom rows than the counts line says'); break; }
    let x = num(line.slice(0, 10));
    let y = num(line.slice(10, 20));
    let z = num(line.slice(20, 30));
    const f = line.trim().split(/\s+/);
    if (Number.isNaN(x) || Number.isNaN(y)) { x = num(f[0]); y = num(f[1]); z = num(f[2]); }
    if (Number.isNaN(x) || Number.isNaN(y)) {
      warnings.push(`Atom ${i + 1} has no usable coordinates`); damage.add('an atom row that cannot be read'); x = 0; y = 0;
    }
    const symbol = (line.length > 31 ? line.slice(31, 34) : (f[3] ?? '')).trim();
    const charge = COLUMN_CHARGE[parseInt(line.slice(36, 39), 10)] ?? 0;
    atoms.push({ x, y, z: orZero(z), symbol, charge, tail: line.slice(34) });
  }
  const bonds: CtabBond[] = [];
  for (let i = 0; i < nb; i++) {
    const line = lines[c + 1 + na + i];
    if (line === undefined) { warnings.push('CTAB truncated: fewer bond lines than declared'); damage.add('fewer bond rows than the counts line says'); break; }
    let f = [num(line.slice(0, 3)), num(line.slice(3, 6)), num(line.slice(6, 9)), num(line.slice(9, 12))];
    if (f.slice(0, 3).some(Number.isNaN)) f = line.trim().split(/\s+/).slice(0, 4).map(num);
    if (f.slice(0, 3).some(Number.isNaN)) {
      warnings.push(`Bond ${i + 1} is malformed and was skipped`); damage.add('a bond row that cannot be read'); continue;
    }
    if (![f[0], f[1]].every((n) => Number.isInteger(n) && n >= 1 && n <= na)) damage.add('a bond to a missing atom');
    bonds.push({ index: i, a1: f[0], a2: f[1], type: f[2], stereo: orZero(f[3]), tail: line.slice(12) });
  }

  // Properties block, up to M  END.
  const props: CtabProp[] = [];
  const aliases: Ctab['aliases'] = [];
  const sgroups = new Map<number, SGroup<number>>();
  const kinds = new Set<CtabProp['kind']>();
  const { lists, smarts, ...v3000Only } = noQueries();
  // Older files have PolymersList before M  END, with property lines on either side of it.
  const end = lines.findIndex((l) => l.startsWith('M  END'));
  const stop = end < 0 ? lines.length : end;
  // An old data block before M  END runs up to the next property line.
  let data = false;
  for (let i = c + 1 + na + nb; i < stop; i++) {
    const line = lines[i];
    if (line.startsWith('$$$$') || (end < 0 && line.startsWith('> '))) break;
    data = line.startsWith('>') || (data && !line.startsWith('M  '));
    // A row of the table after its end: the counts line gives fewer atoms or bonds than the file has.
    if (!data && TABLE_ROW.test(line)) damage.add('more rows than the counts line says');
    const alias = /^A\s+(\d+)$/.exec(line);
    if (alias) { // the next line is the alias text
      i++;
      aliases.push({ atom: Number(alias[1]) - 1, ...(i < stop && { text: lines[i] }) });
      continue;
    }
    if (line.startsWith('G  ')) { reasons.add('group abbreviation'); i++; continue; } // the next line is the group text
    if (line.startsWith('V  ')) { reasons.add('atom value'); continue; }
    if (!line.startsWith('M  ')) continue;
    const tag = line.slice(3, 6).trim();
    if (tag === 'ALS') {
      // One list per L atom; the atom's symbol says it has one.
      const als = alsList(line);
      if (als && atoms[als.atom - 1]?.symbol === 'L' && !lists.has(als.atom - 1)) lists.set(als.atom - 1, als.list);
      else reasons.add(LIST_REASON);
      continue;
    }
    if (tag === 'RGP') {
      // Kept on a locked R#, dropped on a shape (see checkCtab).
      const pairs = rgpPairs(line);
      if (pairs) props.push(...pairs.map(([atom, value]) => ({ kind: 'RGP' as const, atom: atom - 1, value })));
      else reasons.add(RGP_REASON);
      continue;
    }
    if (tag === 'MRV') {
      const m = /^M {2}MRV SMA +(\d+) +(\S.*)$/.exec(line);
      const atom = m ? Number(m[1]) - 1 : -1;
      if (m && atoms[atom] && !smarts.has(atom)) smarts.set(atom, m[2]);
      else reasons.add(MRV_REASON);
      continue;
    }
    if (isSGroupTag(tag)) {
      if (!readSGroupLine(line, sgroups, warnings)) reasons.add(SGROUP_REASON);
      continue;
    }
    if (!PROP_KINDS.has(tag)) { reasons.add(`property M  ${tag}`); continue; }
    const kind = tag as CtabProp['kind'];
    kinds.add(kind);
    const t = line.slice(6).trim().split(/\s+/).map((s) => parseInt(s, 10));
    for (let k = 0; k < t[0]; k++) {
      const atom = t[1 + 2 * k]; const value = t[2 + 2 * k];
      if (Number.isNaN(atom) || Number.isNaN(value) || atom === undefined || value === undefined) {
        warnings.push(`M  ${kind} line is malformed: ${line.slice(0, 40)}`); break;
      }
      props.push({ kind, atom: atom - 1, value });
    }
  }
  if (listCount !== 0 && listCount !== lists.size) reasons.add(LIST_REASON);
  // Molfile rule: any M  CHG line resets the charge column of every atom.
  if (kinds.has('CHG')) {
    for (const a of atoms) a.charge = 0;
    for (const p of props) if (p.kind === 'CHG' && atoms[p.atom]) atoms[p.atom].charge = p.value;
  }
  return {
    atoms, bonds, props, kinds, aliases, rgroups: [], stereo: [], sgroups: [...sgroups.values()], reasons, damage: [...damage],
    lists, smarts, ...v3000Only,
  };
}

function parseV3000(lines: string[], c: number, warnings: string[]): Ctab {
  const reasons = new Set<string>();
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
  const damage = new Set<string>();
  let counts: number[] | null = null;
  let ctabs = 0;
  // The ATOM and BOND blocks that were begun, and those that were also ended.
  const begun = new Set<string>();
  const ended = new Set<string>();
  const atoms: CtabAtom[] = [];
  const bonds: CtabBond[] = [];
  const rgroups: Ctab['rgroups'] = [];
  const atomIds = new Map<number, number>();
  // References by file id, resolved once every atom is read.
  const orderIds = new Map<number, string[]>();
  const endIds = new Map<number, string[]>();
  const linkRows: string[][] = [];
  const bondIds = new Map<number, number>();
  const collection: string[] = [];
  const sgroupRows: string[] = [];
  let collections = 0;
  let bondRow = 0;
  for (const row of rows) {
    let f = row.trim().split(/\s+/);
    if (f[0] === 'BEGIN') {
      section = f[1];
      begun.add(f[1]);
      if (f[1] === 'CTAB') ctabs++;
      // Stereo groups are kept; anything else in a COLLECTION block is refused below, as is an empty one.
      if (f[1] === 'COLLECTION') collections++;
      else if (!V3000_FRAMING.has(f[1])) reasons.add(`V3000 ${f[1]} block`);
      continue;
    }
    if (f[0] === 'END') { if (section === f[1]) ended.add(f[1]); section = ''; continue; }
    if (f[0] === 'COUNTS' && counts === null) counts = f.slice(1, 3).map(Number);
    if (section === 'SGROUP') { sgroupRows.push(row); continue; }
    if (section === 'COLLECTION') { collection.push(row); continue; }
    // Rows outside the atom and bond blocks other than LINKNODE carry chemistry this editor cannot keep.
    // Rows inside any other block are already covered by that block's reason.
    if ((section === '' || section === 'CTAB') && f[0] !== 'COUNTS' && f[0] !== '') {
      if (f[0] === 'LINKNODE') linkRows.push(f.slice(1));
      else reasons.add(`V3000 ${f[0]} row`);
      continue;
    }
    // Lists that refer to atoms by number are taken out of the tail and renumbered when written; RGROUPS
    // (R-group numbers) stays in it. Any other parenthesised list cannot be kept.
    let lists: { key: string; values: string[] }[] = [];
    if (section === 'ATOM' || section === 'BOND') {
      const read = tailLists(f.slice(section === 'ATOM' ? 5 : 4).join(' '), new Set([section === 'ATOM' ? 'ATTCHORD' : 'ENDPTS']));
      const allowed = section === 'ATOM' ? ['RGROUPS', 'ATTCHORD'] : ['ENDPTS'];
      if (!read || !read.lists.every((l) => allowed.includes(l.key)) || new Set(read.lists.map((l) => l.key)).size !== read.lists.length) {
        reasons.add(REFERENCE_REASON);
      } else {
        lists = read.lists;
        f = [...f.slice(0, section === 'ATOM' ? 5 : 4), ...read.tail.split(' ').filter(Boolean)];
      }
    }
    const list = (key: string) => lists.find((l) => l.key === key)?.values;
    if (section === 'ATOM') {
      const groups = list('RGROUPS');
      if (groups) {
        const numbers = counted(groups, 1);
        if (numbers && numbers.every((n) => /^[1-9]\d*$/.test(n))) rgroups.push({ atom: atoms.length, id: Number(f[0]) });
        else reasons.add(REFERENCE_REASON);
      }
      const order = list('ATTCHORD');
      if (order) {
        const items = counted(order, 2);
        if (items) orderIds.set(atoms.length, items); else reasons.add(REFERENCE_REASON);
      }
      const x = num(f[2]); const y = num(f[3]);
      if (Number.isNaN(x) || Number.isNaN(y)) { warnings.push('V3000 atom with unusable coordinates'); damage.add('an atom row that cannot be read'); }
      const rest = f.slice(5);
      const chg = rest.find((t) => t.startsWith('CHG='));
      atomIds.set(Number(f[0]), atoms.length);
      atoms.push({
        x: orZero(x), y: orZero(y), z: orZero(num(f[4])), symbol: f[1] ?? '',
        charge: chg ? orZero(parseInt(chg.slice(4), 10)) : 0, tail: rest.join(' '),
      });
    } else if (section === 'BOND') {
      const index = bondRow++;
      bondIds.set(Number(f[0]), index);
      const ends = list('ENDPTS');
      if (ends) {
        const items = counted(ends, 1);
        if (items) endIds.set(index, items); else reasons.add(REFERENCE_REASON);
      }
      const cfg = f.find((t) => t.startsWith('CFG='));
      const a1 = atomIds.get(Number(f[2])); const a2 = atomIds.get(Number(f[3]));
      if (a1 === undefined || a2 === undefined || Number.isNaN(num(f[1]))) {
        warnings.push('V3000 bond is malformed and was skipped');
        damage.add(a1 === undefined || a2 === undefined ? 'a bond to a missing atom' : 'a bond row that cannot be read');
        continue;
      }
      // CtabBond uses 1-based atom numbers; in V3000 stereo carries the CFG value.
      bonds.push({
        index, a1: a1 + 1, a2: a2 + 1, type: Number(f[1]), stereo: cfg ? Number(cfg.slice(4)) : 0,
        tail: f.slice(4).filter((t) => !t.startsWith('CFG=')).join(' '),
      });
    }
  }
  for (const block of ['ATOM', 'BOND']) if (begun.has(block) && !ended.has(block)) damage.add(`a V3000 ${block} block without its end`);
  // Templates have connection tables of their own; such files are refused for their TEMPLATE block.
  if (counts && ctabs === 1 && (counts[0] !== atoms.length || counts[1] !== bondRow)) damage.add('a COUNTS row that does not match the atoms and bonds');
  // Read last: the rows refer to atoms by id.
  const atomOf = (id: string) => (/^\d+$/.test(id) ? atomIds.get(Number(id)) : undefined);
  const order = new Map<number, { atom: number; name: string }[]>();
  for (const [i, items] of orderIds) {
    const entries = items.flatMap((id, k) => (k % 2 === 0 ? [{ atom: atomOf(id), name: items[k + 1] }] : []));
    if (entries.every((e) => e.atom !== undefined)) order.set(i, entries as { atom: number; name: string }[]);
    else reasons.add(REFERENCE_REASON);
  }
  const ends = new Map<number, number[]>();
  for (const [i, ids] of endIds) {
    const atomsOf = ids.map(atomOf);
    if (atomsOf.every((a) => a !== undefined)) ends.set(i, atomsOf as number[]); else reasons.add(REFERENCE_REASON);
  }
  const links: CtabLink[] = [];
  for (const [min, max, n, ...ids] of linkRows) {
    const atomsOf = ids.map(atomOf);
    if ([min, max, n].every((t) => /^\d+$/.test(t ?? '')) && Number(n) > 0 && ids.length === 2 * Number(n) && atomsOf.every((a) => a !== undefined)) {
      links.push({ min: Number(min), max: Number(max), atoms: atomsOf as number[] });
    } else reasons.add(LINKNODE_REASON);
  }
  const used = new Set<number>();
  const groups = collection.map((row) => stereoGroup(row, atomIds, used));
  const stereo = groups.filter((g): g is CtabStereo => g !== null);
  const names = new Set(stereo.map((g) => `${g.kind}${g.group ?? ''}`));
  if (collections > 1 || (collections === 1 && groups.length === 0) || names.size !== groups.length) reasons.add(COLLECTION_REASON);
  const index = { atom: (id: number) => atomIds.get(id), bond: (id: number) => bondIds.get(id) };
  const sgroups = sgroupRows.map((row) => readSGroupRow(row, index)).filter((g): g is SGroup<number> => g !== null);
  if (sgroups.length !== sgroupRows.length) reasons.add(SGROUP_REASON);
  return {
    atoms, bonds, props: [], kinds: new Set(), aliases: [], rgroups, stereo, sgroups, reasons, damage: [...damage],
    lists: new Map(), smarts: new Map(), order, ends, links,
  };
}
