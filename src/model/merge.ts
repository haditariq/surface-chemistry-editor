import type { Doc, Molecule, SGroup, StereoGroup, Vec } from './types';
import { hidesColumns, parityColumn } from './atomColumns';
import { mapSGroup, moveSGroup } from './sgroups';
import { newId as defaultNewId } from './ids';
import { docBounds } from '../geometry/geometry';

const hasMolecules = (d: Doc) => (d.molecules ?? []).length > 0;
const ctabVersion = (d: Doc) => d.source?.version ?? 2000;

/** mergeDocs refuses to combine molecules that one file cannot hold without changing their chemistry. */
export class MergeConflictError extends Error {
  constructor(reason: string) {
    super(`Cannot combine ${reason} — open the file separately`);
    this.name = 'MergeConflictError';
  }
}

/** A wedged bond on an atom, or an atom parity: what the chiral flag gives a meaning to. */
function hasStereo(d: Doc): boolean {
  const atoms = (d.molecules ?? []).flatMap((m) => m.atoms);
  const ids = new Set(atoms.map((a) => a.id));
  const parity = ctabVersion(d) === 3000
    ? (tail: string) => /(?:^| )CFG=[^0]/.test(tail)
    : (tail: string) => parityColumn(tail) !== 0;
  return atoms.some((a) => parity(a.tail))
    // On a double bond the stereo value means cis/trans either, which the flag does not affect.
    || (d.molecules ?? []).some((m) => m.bonds.some((b) => b.stereo !== 0 && b.code !== 2))
    || d.bonds.some((b) => ['singleUp', 'singleDown', 'singleUpDown'].includes(b.type) && (ids.has(b.from.node) || ids.has(b.to.node)));
}

/** The chiral flag of two docs with molecules; throws if it would change the meaning of a flag-0 doc's stereo. */
function mergedChiral(a: Doc, b: Doc): 0 | 1 {
  const flag = (d: Doc) => d.source?.chiral ?? 0;
  if (flag(a) === flag(b)) return flag(a);
  if (hasStereo(flag(a) === 0 ? a : b)) throw new MergeConflictError('molecules whose stereo flags differ');
  return 1;
}

/**
 * Both docs' stereo groups. Incoming racemic and relative groups get new numbers: atoms that share a number are
 * related to each other, which atoms of two drawings are not. Absolute atoms need no such link and share a group.
 */
function mergedStereo(base: StereoGroup[], incoming: StereoGroup[]): StereoGroup[] {
  const out = base.map((g) => ({ ...g, atoms: [...g.atoms] }));
  const last = (kind: StereoGroup['kind']) => Math.max(0, ...out.map((g) => (g.kind === kind ? g.group ?? 0 : 0)));
  for (const g of incoming) {
    const abs = g.kind === 'ABS' ? out.find((o) => o.kind === 'ABS') : undefined;
    if (abs) abs.atoms.push(...g.atoms);
    else out.push(g.kind === 'ABS' || !base.length ? g : { ...g, group: last(g.kind) + 1 });
  }
  return out;
}

/** Both docs' S-groups. The numbers of the incoming ones follow those of the base. */
function mergedSGroups(base: SGroup[], incoming: SGroup[]): SGroup[] {
  let last = Math.max(0, ...base.map((g) => g.ext ?? 0));
  return [...base, ...incoming.map((g) => (g.ext && base.length ? { ...g, ext: ++last } : g))];
}

/** Drops the source-file index: merged items are new, they have no place in the source file. */
function withoutSrc<T extends { src?: number }>(item: T): Omit<T, 'src'> {
  const { src: _src, ...rest } = item;
  return rest;
}

/**
 * Appends `incoming` to `base` with fresh ids, placed 1 unit to the right of the base content.
 * Molecules keep their file's CTAB version, so molecules from a V2000 and a V3000 file cannot share a doc:
 * that merge throws. So does one that would change the meaning of stereo bonds, or of charge, radical or
 * isotope columns. A base without molecules takes the incoming source version and chiral flag.
 */
export function mergeDocs(base: Doc, incoming: Doc, newId: (prefix: string) => string = defaultNewId): Doc {
  if (hasMolecules(base) && hasMolecules(incoming) && ctabVersion(base) !== ctabVersion(incoming)) {
    throw new MergeConflictError('V2000 and V3000 molecules');
  }
  const chiral = hasMolecules(base) && hasMolecules(incoming) ? mergedChiral(base, incoming) : undefined;
  const bb = docBounds(base); const ib = docBounds(incoming);
  const dx = bb && ib ? bb.x1 + 1 - ib.x0 : 0;
  const map = new Map<string, string>();
  const templates = incoming.templates.map((t) => {
    const id = newId('t-'); map.set(t.id, id);
    return { ...withoutSrc(t), id, x: t.x + dx };
  });
  const molecules: Molecule[] = (incoming.molecules ?? []).map((m) => {
    const atoms = m.atoms.map((a) => {
      const id = newId('a-'); map.set(a.id, id);
      return { ...withoutSrc(a), id, x: a.x + dx };
    });
    const atom = (id: string) => map.get(id)!;
    for (const a of atoms) if (a.order) a.order = a.order.map((o) => ({ atom: atom(o.atom), name: o.name }));
    return {
      id: newId('m-'),
      atoms,
      bonds: m.bonds.map((b) => {
        const id = newId('mb-'); map.set(b.id, id);
        return { ...withoutSrc(b), id, a: atom(b.a), b: atom(b.b), ...(b.ends && { ends: b.ends.map(atom) }) };
      }),
      props: m.props.map((p) => ({ ...p, atom: atom(p.atom) })),
    };
  });
  const bonds = incoming.bonds.flatMap((b) => {
    const from = map.get(b.from.node); const to = map.get(b.to.node);
    if (!from || !to) return [];
    const id = newId('b-'); map.set(b.id, id);
    return [{ ...withoutSrc(b), id, from: { node: from, anchor: [...b.from.anchor] as Vec }, to: { node: to, anchor: [...b.to.anchor] as Vec } }];
  });
  const labels = incoming.labels.flatMap((l) => {
    const node = map.get(l.node);
    if (!node) return [];
    // The Draft block key is dropped so it cannot clash with a label already on the canvas.
    const { key: _key, ...rest } = l;
    return [{ ...rest, id: newId('l-'), node, offset: [l.offset[0], l.offset[1]] as Vec, runs: l.runs.map((r) => ({ ...r })) }];
  });
  const links = [...(base.links ?? []), ...(incoming.links ?? []).map((l) => ({ ...l, atoms: l.atoms.map((id) => map.get(id)!) }))];
  const stereo = mergedStereo(base.stereo ?? [], (incoming.stereo ?? []).map((g) => ({ ...g, atoms: g.atoms.map((id) => map.get(id)!) })));
  for (const g of incoming.sgroups ?? []) map.set(g.id, newId('g-'));
  const sgroups = mergedSGroups(base.sgroups ?? [], (incoming.sgroups ?? []).map((g) => moveSGroup(mapSGroup(g, {
    atom: (id) => map.get(id)!, bond: (id) => map.get(id), group: (id) => map.get(id)!,
  }), [dx, 0])));
  const merged: Doc = {
    ...base,
    templates: [...base.templates, ...templates],
    bonds: [...base.bonds, ...bonds],
    labels: [...base.labels, ...labels],
    ...(stereo.length > 0 && { stereo }),
    ...(sgroups.length > 0 && { sgroups }),
    ...(links.length > 0 && { links }),
    ...((base.molecules || molecules.length > 0) && { molecules: [...(base.molecules ?? []), ...molecules] }),
  };
  // The first molecules in the doc decide its CTAB version (no source means V2000).
  if (!hasMolecules(base) && molecules.length > 0) {
    delete merged.source;
    if (incoming.source) merged.source = { ...incoming.source };
  }
  if (chiral !== undefined) {
    if (chiral !== (base.source?.chiral ?? 0)) merged.source = { version: ctabVersion(base), chiral };
    const all = merged.molecules!;
    const props = all.flatMap((m) => m.props);
    const atoms = all.flatMap((m) => m.atoms.map((a) => ({ key: a.id, tail: a.tail })));
    if (ctabVersion(merged) === 2000 && hidesColumns(atoms, new Set(props.map((p) => p.kind)), props)) {
      throw new MergeConflictError('molecules that store charge, radical or isotope values differently');
    }
  }
  return merged;
}
