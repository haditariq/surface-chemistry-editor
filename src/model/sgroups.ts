import type { SGroup, SGroupField } from './types';

/**
 * What a field of an S-group holds:
 * - atoms / bonds: a list. bond: one bond, then text. attachment: an atom and its leaving atom (if any), then text.
 * - bracket: the ends of a bracket as [x1, y1, x2, y2]. position: where the data of the group is drawn, then the
 *   rest of the field; a position relative to the atoms is kept as text.
 * - pair: text of up to 3 characters. text: any text. mark: nothing.
 */
export type SGroupFieldKind = 'atoms' | 'bonds' | 'bond' | 'attachment' | 'parent' | 'bracket' | 'position' | 'pair' | 'text' | 'mark';

const kinds = (tags: Partial<Record<SGroupFieldKind, string>>) =>
  new Map(Object.entries(tags).flatMap(([kind, names]) => names.split(' ').map((tag): [string, SGroupFieldKind] => [tag, kind as SGroupFieldKind])));

/** The fields this editor keeps, by the CTAB version that stores them. A group with any other field is refused. */
export const SGROUP_FIELDS: Record<2000 | 3000, Map<string, SGroupFieldKind>> = {
  2000: kinds({
    atoms: 'SAL SPA', bonds: 'SBL', bond: 'SBV', attachment: 'SAP', parent: 'SPL', bracket: 'SDI', position: 'SDD',
    pair: 'SST SCN SNC SBT', text: 'SMT SCL SDT SCD SED', mark: 'EXP',
  }),
  3000: kinds({
    atoms: 'ATOMS PATOMS', bonds: 'XBONDS CBONDS', bond: 'CSTATE', attachment: 'SAP', parent: 'PARENT', bracket: 'BRKXYZ',
    position: 'FIELDDISP',
    text: 'SUBTYPE MULT CONNECT COMPNO LABEL BRKTYP ESTATE CLASS SEQID SEQNAME NATREPLACE FIELDNAME FIELDINFO FIELDDATA QUERYTYPE QUERYOP',
  }),
};

/** The lists of the bonds that cross a group's border, which are the only ones a shape can be in. */
const CROSSING = new Set(['SBL', 'XBONDS']);

export const sgroupAtoms = <R>(g: SGroup<R>): R[] => g.fields.flatMap((f) => f.atoms ?? []);
export const sgroupBonds = <R>(g: SGroup<R>): R[] => g.fields.flatMap((f) => f.bonds ?? []);
export const sgroupParents = <R>(g: SGroup<R>): R[] => g.fields.flatMap((f) => (f.parent === undefined ? [] : [f.parent]));

/** True if no group is its own ancestor and every parent is in the list. */
export function hasValidParents<R>(groups: SGroup<R>[]): boolean {
  const byId = new Map(groups.map((g) => [g.id, g]));
  return groups.every((g) => {
    const seen = new Set<R>();
    let next: SGroup<R> | undefined = g;
    while (next) {
      if (seen.has(next.id)) return false;
      seen.add(next.id);
      const parents: R[] = sgroupParents(next);
      if (parents.length > 1 || parents.some((id) => !byId.has(id))) return false;
      next = parents.length ? byId.get(parents[0]) : undefined;
    }
    return true;
  });
}

/** The group with other references. Bonds without one (deleted ones) leave it; atoms and groups must all have one. */
export function mapSGroup<A, B>(g: SGroup<A>, to: { atom(a: A): B; bond(b: A): B | undefined; group(id: A): B }): SGroup<B> {
  const fields = g.fields.flatMap(({ atoms, bonds, parent, ...rest }): SGroupField<B>[] => {
    const left = bonds?.map(to.bond).filter((b): b is B => b !== undefined);
    if (left?.length === 0) return [];
    return [{
      ...rest, ...(atoms && { atoms: atoms.map(to.atom) }), ...(left && { bonds: left }), ...(parent !== undefined && { parent: to.group(parent) }),
    }];
  });
  return { ...g, id: to.group(g.id), fields };
}

/** The group with its brackets and data label moved. A bracket of zeros stands for no bracket, so it stays. */
export function moveSGroup(g: SGroup, [dx, dy]: [number, number]): SGroup {
  const move = (f: SGroupField): SGroupField => {
    if (!f.at || (f.at.length === 4 && f.at.every((n) => n === 0))) return f;
    return { ...f, at: f.at.map((n, i) => n + (i % 2 ? dy : dx)) };
  };
  return { ...g, fields: g.fields.map(move) };
}

/** The group with a new shape bond on one of its atoms in its list of crossing bonds, if it has such a list. */
export function addCrossingBond(g: SGroup, atoms: string[], bond: string): SGroup {
  const last = g.fields.filter((f) => CROSSING.has(f.tag)).pop();
  if (!last || !sgroupAtoms(g).some((a) => atoms.includes(a))) return g;
  return { ...g, fields: g.fields.map((f) => (f === last ? { ...f, bonds: [...f.bonds!, bond] } : f)) };
}
