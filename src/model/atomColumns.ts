import { defaultMass } from './elements';
import type { MolAtom, MolProp } from './types';

/** V2000 charge column code → charge; 4 is a doublet radical, not a charge. */
export const COLUMN_CHARGE: Record<number, number> = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };

/** Columns of a V2000 atom line, from its tail (the line from col 35 on). */
const column = (from: number, to: number) => (tail: string): number => parseInt(tail.slice(from, to), 10) || 0;
export const massColumn = column(0, 2);
export const chargeColumn = column(2, 5);
export const parityColumn = column(5, 8);
const valenceColumn = column(14, 17);

/** What an atom says besides its symbol and charge; a missing field means the file doesn't say. */
export interface AtomMarks {
  /** Mass number. */
  mass?: number;
  /** M  RAD code: 1 singlet, 2 doublet, 3 triplet. */
  radical?: number;
  /** Explicit valence, which replaces the usual one. */
  valence?: number;
}

/**
 * The isotope, radical and valence of an atom. `props` are its own M  ISO/RAD entries, which win over its V2000
 * columns (the reader refuses files where programs disagree on that; see hidesColumns).
 */
export function atomMarks(atom: MolAtom, props: MolProp[], version: 2000 | 3000): AtomMarks {
  if (version === 3000) {
    const field = (name: string) => {
      const m = new RegExp(`(?:^| )${name}=(-?\\d+)(?: |$)`).exec(atom.tail);
      return m ? Number(m[1]) : undefined;
    };
    const valence = field('VAL');
    return { mass: field('MASS') || undefined, radical: field('RAD') || undefined, valence: valence === -1 ? 0 : valence || undefined };
  }
  const prop = (kind: MolProp['kind']) => props.find((p) => p.kind === kind && p.atom === atom.id)?.value;
  const diff = massColumn(atom.tail);
  const base = defaultMass(atom.symbol);
  const valence = valenceColumn(atom.tail);
  return {
    mass: (prop('ISO') ?? (diff !== 0 && base !== undefined ? base + diff : 0)) || undefined,
    radical: (prop('RAD') ?? (chargeColumn(atom.tail) === 4 ? 2 : 0)) || undefined,
    valence: valence === 15 ? 0 : valence || undefined,
  };
}

/**
 * True if `M  CHG/RAD/ISO` lines hide a V2000 column that still says something else. Programs disagree on how
 * to read such a column. `kinds` are the lines present, even when empty or only on shapes; `props` their
 * entries. Charge columns under an `M  CHG` line are not a conflict: that line always wins.
 */
export function hidesColumns<K>(
  atoms: { key: K; tail: string }[],
  kinds: ReadonlySet<MolProp['kind']>,
  props: { kind: MolProp['kind']; atom: K }[],
): boolean {
  const on = (kind: MolProp['kind']) => new Set(props.filter((p) => p.kind === kind).map((p) => p.atom));
  const rad = on('RAD');
  const iso = on('ISO');
  return atoms.some(({ key, tail }) => {
    const code = chargeColumn(tail);
    return (code === 4 && (kinds.has('CHG') || kinds.has('RAD')) && !rad.has(key))
      || (code in COLUMN_CHARGE && kinds.has('RAD') && !kinds.has('CHG'))
      || (massColumn(tail) !== 0 && kinds.has('ISO') && !iso.has(key));
  });
}
