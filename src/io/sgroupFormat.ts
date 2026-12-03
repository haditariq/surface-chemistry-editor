import { hasValidParents, sgroupAtoms, SGROUP_FIELDS } from '../model/sgroups';
import type { SGroup, SGroupField } from '../model/types';

// S-groups as they are stored in a connection table. While reading, atoms and bonds are 0-based indices and groups
// have their number in the file; while writing, all three are numbers in the new file. Every reader function
// returns null or false for anything it cannot read in full, because the file is then protected.

const pad3 = (n: number | string) => String(n).padStart(3);
const f4 = (n: number) => n.toFixed(4);
const f10 = (n: number) => f4(n).padStart(10);
const int = (s: string | undefined): number => (s !== undefined && /^\s*\d+\s*$/.test(s) ? Number(s) : NaN);
const float = (s: string | undefined): number => (s !== undefined && s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : NaN);
const words = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean);

/** Text as it can be stored in a molfile; t_95_0 is refused because Chemotion reads it as a shape (see isKeptAlias). */
export const isSGroupText = (text: string): boolean => !/[\r\n]|t_\d+_\d+/.test(text);
export const isSGroupType = (type: string): boolean => /^[A-Z]{3}$/.test(type);

/** True if the groups can be kept: each has atoms, and their texts and parents are fine. */
export function areKeptSGroups<R>(groups: SGroup<R>[]): boolean {
  return new Set(groups.map((g) => g.id)).size === groups.length && hasValidParents(groups)
    && groups.every((g) => isSGroupType(g.type) && sgroupAtoms(g).length > 0 && g.fields.every((f) => isSGroupText(f.text ?? '')));
}

/** `n a b c ...` with n numbers after n; null if it isn't. */
function list(values: string[]): number[] | null {
  const [n, ...items] = values.map(int);
  return n > 0 && items.length === n && !items.some(Number.isNaN) ? items : null;
}

/** Where the data of a group is drawn: x and y, 4 characters, D or A, then A(bsolute) or R(elative). */
function position(tag: string, text: string): SGroupField<number> | null {
  const at = [float(text.slice(0, 10)), float(text.slice(10, 20))];
  if (at.some(Number.isNaN)) return null;
  if (text[25] === 'R') return { tag, text };
  return text[25] === 'A' ? { tag, at, text: text.slice(20) } : null;
}

// --- V2000 ---

/** Adds an S-group property line to the groups. Returns false if it can't be read. */
export function readSGroupLine(line: string, groups: Map<number, SGroup<number>>, warnings: string[]): boolean {
  const tag = line.slice(3, 6);
  if (tag === 'SDS') return line.slice(6, 10) === ' EXP' && readExpanded(line, groups, warnings);
  if (tag === 'STY' || tag === 'SLB' || ['pair', 'parent'].includes(SGROUP_FIELDS[2000].get(tag) ?? '')) return readPairs(tag, line, groups);
  const group = groups.get(int(line.slice(7, 10)));
  const fields = group && readFields(tag, line);
  if (!fields) return false;
  group.fields.push(...fields);
  return true;
}

function readExpanded(line: string, groups: Map<number, SGroup<number>>, warnings: string[]): boolean {
  const ids = list(words(line.slice(10)));
  // Ketcher numbers the groups differently in this line once one was deleted.
  for (const id of ids ?? []) {
    const group = groups.get(id);
    if (group) group.fields.push({ tag: 'EXP' });
    else warnings.push(`M  SDS EXP for S-group ${id} ignored: there is no such group`);
  }
  return ids !== null;
}

function readPairs(tag: string, line: string, groups: Map<number, SGroup<number>>): boolean {
  const [n, ...values] = words(line.slice(6));
  if (!(int(n) > 0) || values.length !== 2 * int(n)) return false;
  for (let i = 0; i < values.length; i += 2) {
    const id = int(values[i]);
    const value = values[i + 1];
    const group = groups.get(id);
    if (tag === 'STY') {
      if (group || !(id > 0)) return false;
      groups.set(id, { id, type: value, fields: [] });
    } else if (!group) return false;
    else if (tag === 'SLB') {
      if (group.ext !== undefined || Number.isNaN(int(value))) return false;
      group.ext = int(value);
    } else if (tag === 'SPL') {
      if (Number.isNaN(int(value))) return false;
      group.fields.push({ tag, parent: int(value) });
    } else if (value.length > 3) return false;
    else group.fields.push({ tag, text: value });
  }
  return true;
}

function readFields(tag: string, line: string): SGroupField<number>[] | null {
  switch (SGROUP_FIELDS[2000].get(tag)) {
    case 'atoms':
    case 'bonds': {
      const items = list(words(line.slice(10)))?.map((n) => n - 1);
      return items ? [{ tag, [tag === 'SBL' ? 'bonds' : 'atoms']: items }] : null;
    }
    case 'bond': {
      const bond = int(line.slice(10, 14));
      return Number.isNaN(bond) ? null : [{ tag, bonds: [bond - 1], text: line.slice(14) }];
    }
    case 'attachment': return readAttachments(tag, line);
    case 'bracket': {
      const at = [13, 23, 33, 43].map((from) => float(line.slice(from, from + 10)));
      return int(line.slice(10, 13)) === 4 && line.length <= 53 && !at.some(Number.isNaN) ? [{ tag, at }] : null;
    }
    case 'position': {
      const field = position(tag, line.slice(11));
      return field && [field];
    }
    case 'text': return [{ tag, text: line.slice(11) }];
    default: return null;
  }
}

/** Up to 6 entries of 11 characters: the atom, its leaving atom (0 = none) and a name of 2 characters. */
function readAttachments(tag: string, line: string): SGroupField<number>[] | null {
  const n = int(line.slice(10, 13));
  if (!(n > 0) || line.length > 13 + 11 * n) return null;
  const out: SGroupField<number>[] = [];
  for (let i = 0; i < n; i++) {
    const entry = line.slice(13 + 11 * i, 24 + 11 * i);
    const [atom, leaving] = [int(entry.slice(0, 4)), int(entry.slice(4, 8))];
    if (!(atom > 0) || Number.isNaN(leaving)) return null;
    out.push({ tag, atoms: [atom - 1, ...(leaving ? [leaving - 1] : [])], text: entry.slice(9).trim() });
  }
  return out;
}

const LIST = 15;
const chunks = <T>(items: T[]): T[][] => Array.from({ length: Math.ceil(items.length / LIST) }, (_, i) => items.slice(LIST * i, LIST * (i + 1)));

function fieldLines(id: string, { tag, atoms, bonds, parent, at, text = '' }: SGroupField<number>): string[] {
  const start = `M  ${tag} ${id}`;
  switch (SGROUP_FIELDS[2000].get(tag)) {
    case 'atoms':
    case 'bonds': return chunks((atoms ?? bonds)!).map((part) => `${start}${pad3(part.length)}${part.map((n) => ` ${pad3(n)}`).join('')}`);
    case 'bond': return [`${start} ${pad3(bonds![0])}${text}`];
    case 'attachment': return [`${start}  1 ${pad3(atoms![0])} ${pad3(atoms![1] ?? 0)} ${text.padEnd(2)}`];
    case 'parent': return [`M  ${tag}  1 ${id} ${pad3(parent!)}`];
    case 'pair': return [`M  ${tag}  1 ${id} ${/^\d+$/.test(text) ? pad3(text) : text.padEnd(3)}`];
    case 'bracket': return [`${start}  4${at!.map(f10).join('')}`];
    case 'mark': return [];
    default: return [`${start} ${at?.map(f10).join('') ?? ''}${text}`];
  }
}

export function sgroupLines(groups: SGroup<number>[]): string[] {
  const expanded = groups.filter((g) => g.fields.some((f) => f.tag === 'EXP')).map((g) => g.id);
  return [
    ...groups.flatMap((g) => [
      `M  STY  1 ${pad3(g.id)} ${g.type}`,
      ...(g.ext === undefined ? [] : [`M  SLB  1 ${pad3(g.id)} ${pad3(g.ext)}`]),
      ...g.fields.flatMap((f) => fieldLines(pad3(g.id), f)),
    ]),
    ...chunks(expanded).map((part) => `M  SDS EXP${pad3(part.length)}${part.map((n) => ` ${pad3(n)}`).join('')}`),
  ];
}

// --- V3000 ---

/** Where the file's atom and bond numbers are. */
export interface SGroupIndex { atom(id: number): number | undefined; bond(id: number): number | undefined }

/** Reads one row of an SGROUP block. */
export function readSGroupRow(row: string, index: SGroupIndex): SGroup<number> | null {
  const head = /^\s*([1-9]\d*)\s+(\S+)\s+(\d+)(?=\s|$)/.exec(row);
  if (!head) return null;
  const group: SGroup<number> = { id: Number(head[1]), type: head[2], ext: Number(head[3]), fields: [] };
  const rest = row.slice(head[0].length).trimEnd();
  const field = /\s+([A-Z]+)=("(?:[^"]|"")*"|\([^()]*\)|(?!["(])\S*)(?=\s|$)/y;
  while (field.lastIndex < rest.length) {
    const m = field.exec(rest);
    const read = m && readValue(m[1], m[2], index);
    if (!read) return null;
    group.fields.push(read);
  }
  return group;
}

function readValue(tag: string, value: string, index: SGroupIndex): SGroupField<number> | null {
  const kind = SGROUP_FIELDS[3000].get(tag);
  if (kind === 'text') return value.startsWith('(') ? null : { tag, text: value };
  if (kind === 'parent') return Number.isNaN(int(value)) ? null : { tag, parent: int(value) };
  if (kind === 'position') {
    const read = value.startsWith('"') ? position(tag, value.slice(1, -1)) : null;
    return read && { ...read, text: read.at ? read.text : value.slice(1, -1) };
  }
  const items = value.startsWith('(') ? words(value.slice(1, -1)) : [];
  const n = int(items.shift());
  if (!(n > 0) || items.length !== n) return null;
  const all = (find: (id: number) => number | undefined, ids: string[]) => {
    const found = ids.map((id) => find(int(id)));
    return found.every((i) => i !== undefined) ? found : null;
  };
  switch (kind) {
    case 'atoms': { const atoms = all(index.atom, items); return atoms && { tag, atoms }; }
    case 'bonds': { const bonds = all(index.bond, items); return bonds && { tag, bonds }; }
    case 'bond': { const bonds = all(index.bond, items.slice(0, 1)); return bonds && { tag, bonds, text: items.slice(1).join(' ') }; }
    case 'attachment': {
      const atoms = all(index.atom, items[1] === '0' ? items.slice(0, 1) : items.slice(0, 2));
      return atoms && n === 3 ? { tag, atoms, text: items[2] } : null;
    }
    case 'bracket': {
      const [x1, y1, z1, x2, y2, z2, ...third] = items.map(float);
      const flat = third.length === 3 && [z1, z2, ...third].every((z) => z === 0);
      return flat && ![x1, y1, x2, y2].some(Number.isNaN) ? { tag, at: [x1, y1, x2, y2] } : null;
    }
    default: return null;
  }
}

function fieldValue({ tag, atoms, bonds, parent, at, text = '' }: SGroupField<number>): string {
  const listed = (items: (number | string)[]) => `(${items.length} ${items.join(' ')})`;
  switch (SGROUP_FIELDS[3000].get(tag)) {
    case 'atoms':
    case 'bonds': return listed((atoms ?? bonds)!);
    case 'bond': return listed([bonds![0], ...words(text)]);
    case 'attachment': return listed([atoms![0], atoms![1] ?? 0, text]);
    case 'parent': return String(parent);
    case 'bracket': { const [x1, y1, x2, y2] = at!.map(f4); return listed([x1, y1, 0, x2, y2, 0, 0, 0, 0]); }
    case 'position': return `"${at?.map(f10).join('') ?? ''}${text}"`;
    default: return text;
  }
}

/** The rows of an SGROUP block, not yet cut into lines. */
export const sgroupRows = (groups: SGroup<number>[]): string[] =>
  groups.map((g) => [g.id, g.type, g.ext ?? 0, ...g.fields.map((f) => `${f.tag}=${fieldValue(f)}`)].join(' '));
