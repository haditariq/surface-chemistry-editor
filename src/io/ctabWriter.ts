import type { Bond, Doc, MolAtom, MolBond, MolProp, SGroup, TemplateNode } from '../model/types';
import { bondInfo } from '../model/bondTypes';
import { COLUMN_CHARGE, chargeColumn } from '../model/atomColumns';
import { mapSGroup } from '../model/sgroups';
import { sgroupLines, sgroupRows } from './sgroupFormat';

const f4 = (n: number) => n.toFixed(4);
const pad3 = (n: number) => String(n).padStart(3, ' ');
const pad4 = (n: number) => String(n).padStart(4, ' ');

type AtomItem = { shape: TemplateNode } | { atom: MolAtom };
type BondItem = { bond: Bond } | { molBond: MolBond };

/** Items with a source index first, in file order; then the new ones in doc order. */
function fileOrder<T>(withSrc: { item: T; src?: number }[]): T[] {
  const kept = withSrc.filter((x) => x.src !== undefined).sort((a, b) => a.src! - b.src!);
  return [...kept, ...withSrc.filter((x) => x.src === undefined)].map((x) => x.item);
}

/**
 * Keeps connected atoms together: components in order of their first atom, each in its given order.
 * Indigo regroups atoms this way when Ketcher opens a file, and Chemotion then finds the shapes by atom
 * position, so any other order would put shapes on the wrong atoms. Atoms keep their relative order
 * inside a component, so parity values stay valid.
 */
function groupConnected(atoms: AtomItem[], pairs: [string, string][]): AtomItem[] {
  const ids = atoms.map((x) => ('shape' in x ? x.shape.id : x.atom.id));
  const at = new Map(ids.map((id, i) => [id, i]));
  const parent = atoms.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (const [a, b] of pairs) parent[root(at.get(a)!)] = root(at.get(b)!);
  const groups = new Map<number, AtomItem[]>();
  atoms.forEach((x, i) => {
    const group = groups.get(root(i));
    if (group) group.push(x); else groups.set(root(i), [x]);
  });
  return [...groups.values()].flat();
}

/** The written atom and bond order of a doc, with every reference renumbered from it. */
export interface CtabPlan {
  atoms: AtomItem[];
  bonds: BondItem[];
  /** 0-based written atom index of every shape and atom id. */
  index: Map<string, number>;
  /** Shapes in written order with their absolute atom index. */
  shapes: { t: TemplateNode; atom: number }[];
  /** Doc.bonds in written order with their absolute bond index. */
  shapeBonds: { b: Bond; bond: number }[];
  v3000: boolean;
}

export function planCtab(doc: Doc): CtabPlan {
  const molecules = doc.molecules ?? [];
  const ordered = fileOrder<AtomItem>([
    ...doc.templates.map((t) => ({ item: { shape: t }, src: t.src })),
    ...molecules.flatMap((m) => m.atoms.map((a) => ({ item: { atom: a }, src: a.src }))),
  ]);
  const ids = new Set(ordered.map((x) => ('shape' in x ? x.shape.id : x.atom.id)));
  const known = (a: string, b: string) => ids.has(a) && ids.has(b);
  // Bonds whose ends were deleted are dropped rather than written dangling.
  const bonds = fileOrder<BondItem>([
    ...doc.bonds.filter((b) => known(b.from.node, b.to.node)).map((b) => ({ item: { bond: b }, src: b.src })),
    ...molecules.flatMap((m) => m.bonds.filter((b) => known(b.a, b.b)).map((b) => ({ item: { molBond: b }, src: b.src }))),
  ]);
  const atoms = groupConnected(ordered, bonds.map((x) => ('bond' in x ? [x.bond.from.node, x.bond.to.node] : [x.molBond.a, x.molBond.b])));
  const index = new Map(atoms.map((x, i) => ['shape' in x ? x.shape.id : x.atom.id, i]));
  const shapes = atoms.flatMap((x, atom) => ('shape' in x ? [{ t: x.shape, atom }] : []));
  const shapeBonds = bonds.flatMap((x, bond) => ('bond' in x ? [{ b: x.bond, bond }] : []));
  // Files with molecules keep their CTAB version; pure-surface files need V3000 only for dative/hydrogen.
  const v3000 = molecules.length
    ? doc.source?.version === 3000
    : shapeBonds.some(({ b }) => bondInfo(b.type).needsV3000);
  return { atoms, bonds, index, shapes, shapeBonds, v3000 };
}

/** A V3000 line over 80 characters, cut into 78-character pieces that each end with the continuation `-`. */
function v30(line: string): string[] {
  if (line.length <= 80) return [line];
  const out: string[] = [];
  let rest = line.slice(7);
  while (7 + rest.length > 80) {
    out.push(`M  V30 ${rest.slice(0, 71)}-`);
    rest = rest.slice(71);
  }
  return [...out, `M  V30 ${rest}`];
}

/** Lines from the counts line up to, not including, `M  END`. */
export function writeCtab(doc: Doc, plan: CtabPlan): string[] {
  const { atoms, bonds, index, v3000 } = plan;
  const mixed = Boolean(doc.molecules?.length);
  const ends = (b: Bond) => [index.get(b.from.node)! + 1, index.get(b.to.node)! + 1];
  const molEnds = (b: MolBond) => [index.get(b.a)! + 1, index.get(b.b)! + 1];
  // Pure-surface files always write 0; files with molecules keep the flag they were read with.
  const chiral = mixed ? doc.source?.chiral ?? 0 : 0;
  const sgroups = numberedSGroups(doc, plan);
  const out: string[] = [];
  if (v3000) {
    out.push('  0  0  0     0  0            999 V3000');
    out.push('M  V30 BEGIN CTAB');
    out.push(`M  V30 COUNTS ${atoms.length} ${bonds.length} ${sgroups.length} 0 ${chiral}`);
    out.push('M  V30 BEGIN ATOM');
    atoms.forEach((x, i) => {
      if ('shape' in x) { out.push(`M  V30 ${i + 1} R# ${f4(x.shape.x)} ${f4(x.shape.y)} 0 0`); return; }
      const a = x.atom;
      const order = a.order?.flatMap((o) => [index.get(o.atom)! + 1, o.name]);
      out.push(...v30(`M  V30 ${i + 1} ${a.symbol} ${f4(a.x)} ${f4(a.y)} ${f4(a.z)}${a.tail ? ' ' + a.tail : ''}${order ? ` ATTCHORD=(${order.length} ${order.join(' ')})` : ''}`));
    });
    out.push('M  V30 END ATOM');
    out.push('M  V30 BEGIN BOND');
    bonds.forEach((x, n) => {
      if ('bond' in x) {
        const { type, cfg } = bondInfo(x.bond.type).v3000;
        const [i, j] = ends(x.bond);
        out.push(`M  V30 ${n + 1} ${type} ${i} ${j}${cfg > 0 ? ` CFG=${cfg}` : ''}`);
        return;
      }
      const b = x.molBond;
      const [i, j] = molEnds(b);
      const endpoints = b.ends?.map((id) => index.get(id)! + 1);
      out.push(...v30(`M  V30 ${n + 1} ${b.code} ${i} ${j}${b.stereo ? ` CFG=${b.stereo}` : ''}${b.tail ? ' ' + b.tail : ''}${
        endpoints ? ` ENDPTS=(${endpoints.length} ${endpoints.join(' ')})` : ''}`));
    });
    out.push('M  V30 END BOND');
    for (const l of doc.links ?? []) {
      // A link node whose molecule was deleted is not written (deleting a molecule also removes it).
      if (l.atoms.every((id) => index.has(id))) out.push(...v30(`M  V30 LINKNODE ${l.min} ${l.max} ${l.atoms.length / 2} ${l.atoms.map((id) => index.get(id)! + 1).join(' ')}`));
    }
    if (sgroups.length) out.push('M  V30 BEGIN SGROUP', ...sgroupRows(sgroups).flatMap((row) => v30(`M  V30 ${row}`)), 'M  V30 END SGROUP');
    out.push(...stereoLines(doc, index));
    out.push('M  V30 END CTAB');
    return out;
  }
  // The number of atom lists, as Ketcher writes it.
  const lists = atoms.filter((x) => 'atom' in x && x.atom.list).length;
  out.push(`${pad3(atoms.length)}${pad3(bonds.length)}${pad3(lists)}  0${pad3(chiral)}  0  0  0  0  0999 V2000`);
  const charges = v2000Charges(doc, plan);
  const coords = (x: number, y: number, z: number) => `${f4(x).padStart(10)}${f4(y).padStart(10)}${f4(z).padStart(10)}`;
  for (const x of atoms) {
    out.push('shape' in x
      ? `${coords(x.shape.x, x.shape.y, 0)} ${'R#'.padEnd(3)}${'  0'.repeat(12)}`
      : `${coords(x.atom.x, x.atom.y, x.atom.z)} ${x.atom.symbol.padEnd(3)}${charges.columns ? withChargeColumn(x.atom.tail, x.atom.charge) : x.atom.tail}`);
  }
  for (const x of bonds) {
    if ('bond' in x) {
      const info = bondInfo(x.bond.type);
      // Ketcher writes dative/hydrogen as V2000 codes 9/10 in files with molecules.
      const { type, stereo } = mixed && info.needsV3000 ? { type: info.v3000.type, stereo: 0 } : info.v2000;
      const [i, j] = ends(x.bond);
      out.push(`${pad3(i)}${pad3(j)}${pad3(type)}${pad3(stereo)}  0  0  0`);
    } else {
      const [i, j] = molEnds(x.molBond);
      out.push(`${pad3(i)}${pad3(j)}${pad3(x.molBond.code)}${pad3(x.molBond.stereo)}${x.molBond.tail}`);
    }
  }
  atoms.forEach((x, i) => { if ('atom' in x && x.atom.alias !== undefined) out.push(`A  ${pad3(i + 1)}`, x.atom.alias); });
  atoms.forEach((x, i) => {
    const list = 'atom' in x ? x.atom.list : undefined;
    if (list) out.push(`M  ALS${pad4(i + 1)}${pad3(list.symbols.length)} ${list.not ? 'T' : 'F'} ${list.symbols.map((s) => s.padEnd(4)).join('')}`);
  });
  atoms.forEach((x, i) => { if ('atom' in x && x.atom.smarts !== undefined) out.push(`M  MRV SMA${pad4(i + 1)} ${x.atom.smarts}`); });
  out.push(...propLines(charges.props, index), ...sgroupLines(sgroups));
  return out;
}

/** The S-groups with the numbers their atoms, bonds and parents get in the written file. */
function numberedSGroups(doc: Doc, { index, bonds }: CtabPlan): SGroup<number>[] {
  const groups = doc.sgroups ?? [];
  if (!groups.length) return [];
  const bondNumber = new Map(bonds.map((x, i) => ['bond' in x ? x.bond.id : x.molBond.id, i + 1]));
  const groupNumber = new Map(groups.map((g, i) => [g.id, i + 1]));
  return groups.map((g) => mapSGroup(g, {
    atom: (id) => index.get(id)! + 1, bond: (id) => bondNumber.get(id), group: (id) => groupNumber.get(id)!,
  }));
}

/** The stereo groups as a V3000 COLLECTION block; nothing without groups. */
function stereoLines(doc: Doc, index: Map<string, number>): string[] {
  const rows = (doc.stereo ?? []).flatMap(({ kind, group, atoms }) => {
    const numbers = atoms.flatMap((id) => (index.has(id) ? [index.get(id)! + 1] : []));
    return numbers.length ? v30(`M  V30 MDLV30/STE${kind}${group ?? ''} ATOMS=(${numbers.length} ${numbers.join(' ')})`) : [];
  });
  return rows.length ? ['M  V30 BEGIN COLLECTION', ...rows, 'M  V30 END COLLECTION'] : [];
}

const CHARGE_CODE = new Map<number, number>([[0, 0], ...Object.entries(COLUMN_CHARGE).map(([code, charge]): [number, number] => [charge, Number(code)])]);

/**
 * How V2000 charges are written. Any `M  CHG` line makes readers ignore every charge column, so:
 * with CHG props, the props are written, plus an entry for each charged atom no prop covers, and the
 * columns stay as read; without them, each column must carry the atom's charge (it may still hold a
 * value an `M  CHG` line used to mask); a charge the column cannot hold (|charge| > 3), or an
 * `M  RAD` line (which hides the columns too), turns every charge into `M  CHG` instead.
 */
function v2000Charges(doc: Doc, plan: CtabPlan): { props: MolProp[]; columns: boolean } {
  const props = (doc.molecules ?? []).flatMap((m) => m.props).filter((p) => plan.index.has(p.atom));
  const atoms = plan.atoms.flatMap((x) => ('atom' in x ? [x.atom] : []));
  if (props.some((p) => p.kind === 'CHG')) {
    // The CHG lines mask every column, so a charge that only a column carried (a merged molecule) needs its own entry.
    const covered = new Set(props.filter((p) => p.kind === 'CHG').map((p) => p.atom));
    const extra = atoms.filter((a) => a.charge !== 0 && !covered.has(a.id)).map((a): MolProp => ({ kind: 'CHG', atom: a.id, value: a.charge }));
    return { props: [...props, ...extra], columns: false };
  }
  const fits = props.some((p) => p.kind === 'RAD') ? (a: MolAtom) => a.charge === 0 : (a: MolAtom) => CHARGE_CODE.has(a.charge);
  if (atoms.every(fits)) return { props, columns: true };
  const chg = atoms.filter((a) => a.charge !== 0).map((a): MolProp => ({ kind: 'CHG', atom: a.id, value: a.charge }));
  return { props: [...chg, ...props], columns: false };
}

/** The tail with its charge column (tail chars 2..5 = file cols 37–39) set to the code of charge; unchanged if it already reads as charge. */
function withChargeColumn(tail: string, charge: number): string {
  if ((COLUMN_CHARGE[chargeColumn(tail)] ?? 0) === charge) return tail;
  const t = tail.padEnd(5);
  return `${t.slice(0, 2)}${pad3(CHARGE_CODE.get(charge)!)}${t.slice(5)}`;
}

/** V2000 property lines (`M  CHG`, `M  RGP`, ...), grouped by kind in order of first use, 8 pairs per line. */
function propLines(all: MolProp[], index: Map<string, number>): string[] {
  const byKind = new Map<MolProp['kind'], MolProp[]>();
  for (const p of all) byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);
  const out: string[] = [];
  for (const [kind, props] of byKind) {
    for (let k = 0; k < props.length; k += 8) {
      const chunk = props.slice(k, k + 8);
      out.push(`M  ${kind}${pad3(chunk.length)}${chunk.map((p) => `${pad4(index.get(p.atom)! + 1)}${pad4(p.value)}`).join('')}`);
    }
  }
  return out;
}
