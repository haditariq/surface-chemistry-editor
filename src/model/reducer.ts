import type { Bond, BondEnd, BondType, Doc, TextRun, Vec } from './types';
import { defaultLabelOffset } from './types';
import { isLockedR } from './elements';
import { addCrossingBond, mapSGroup, moveSGroup, sgroupAtoms } from './sgroups';
import { MIN_SIZE } from './resize';

export type Action =
  | { type: 'load'; doc: Doc }
  | { type: 'merge'; merged: Doc }
  | { type: 'addTemplate'; id: string; templateId: number; w: number; h: number; at: Vec }
  /** Replacing keeps whatever w/h the caller passes; the UI passes the node's current size so a resize survives. */
  | { type: 'replaceTemplate'; id: string; templateId: number; w: number; h: number }
  /** New box for a shape; attached bond anchors and the label gap follow, all in one action. */
  | { type: 'resizeNode'; id: string; x: number; y: number; w: number; h: number }
  /** Moves shapes and, when given, every atom of whole molecules. */
  | { type: 'moveNodes'; ids: string[]; molecules?: string[]; delta: Vec }
  | { type: 'moveLabel'; id: string; delta: Vec }
  /** Deleting a shape or a molecule also removes every bond with an end on it. */
  | { type: 'deleteItems'; templates: string[]; bonds: string[]; labels: string[]; molecules?: string[] }
  | { type: 'connect'; id: string; from: BondEnd; to: BondEnd; bondType: BondType }
  /** Sets exactly this type (the context menu); unlike clickBond it never cycles. */
  | { type: 'setBondType'; id: string; bondType: BondType }
  | { type: 'clickBond'; id: string; tool: BondType }
  | { type: 'setLabel'; id: string; node: string; runs: TextRun[] };

const isAtom = (doc: Doc, id: string) => (doc.molecules ?? []).some((m) => m.atoms.some((a) => a.id === id));

const CYCLE: BondType[] = ['single', 'double', 'triple'];
const STEREO: BondType[] = ['singleUp', 'singleDown', 'singleUpDown', 'doubleCisTrans'];

export function reduce(doc: Doc, action: Action): Doc {
  switch (action.type) {
    case 'load':
      return action.doc;

    case 'merge':
      // The merged doc is computed once by the caller (ids are random), so reducing stays pure.
      // Merging nothing (e.g. an empty incoming drawing) must not add an undo step.
      if (action.merged.templates.length === doc.templates.length && action.merged.bonds.length === doc.bonds.length
        && action.merged.labels.length === doc.labels.length
        && (action.merged.molecules?.length ?? 0) === (doc.molecules?.length ?? 0)) return doc;
      return action.merged;

    case 'addTemplate':
      return {
        ...doc,
        templates: [...doc.templates, {
          id: action.id, templateId: action.templateId,
          x: action.at[0], y: action.at[1], w: action.w, h: action.h,
        }],
      };

    case 'replaceTemplate': {
      if (!doc.templates.some((t) => t.id === action.id)) return doc;
      return {
        ...doc,
        templates: doc.templates.map((t) =>
          t.id === action.id ? { ...t, templateId: action.templateId, w: action.w, h: action.h } : t),
      };
    }

    case 'resizeNode': {
      const node = doc.templates.find((t) => t.id === action.id);
      if (!node) return doc;
      const w = Math.max(MIN_SIZE, action.w);
      const h = Math.max(MIN_SIZE, action.h);
      if (node.x === action.x && node.y === action.y && node.w === w && node.h === h) return doc;
      const sx = w / node.w;
      const sy = h / node.h;
      // Anchors are relative to the centre, so scaling them keeps each bond end at the same spot on the image.
      const end = (e: BondEnd): BondEnd => (e.node === node.id ? { ...e, anchor: [e.anchor[0] * sx, e.anchor[1] * sy] } : e);
      // A label beside the shape keeps its gap to the edge; one inside the shape stays put.
      const gap = (o: number, size: number, next: number) => (Math.abs(o) >= size / 2 ? o + Math.sign(o) * (next - size) / 2 : o);
      return {
        ...doc,
        templates: doc.templates.map((t) => (t === node ? { ...t, x: action.x, y: action.y, w, h } : t)),
        bonds: doc.bonds.map((b) => (b.from.node === node.id || b.to.node === node.id ? { ...b, from: end(b.from), to: end(b.to) } : b)),
        labels: doc.labels.map((l) => (l.node === node.id ? { ...l, offset: [gap(l.offset[0], node.w, w), gap(l.offset[1], node.h, h)] } : l)),
      };
    }

    case 'moveNodes': {
      const ids = new Set(action.ids);
      const mols = new Set(action.molecules ?? []);
      const [dx, dy] = action.delta;
      const movesShapes = doc.templates.some((t) => ids.has(t.id));
      const movesMolecules = (doc.molecules ?? []).some((m) => mols.has(m.id));
      if (!movesShapes && !movesMolecules) return doc;
      const atoms = new Set((doc.molecules ?? []).flatMap((m) => (mols.has(m.id) ? m.atoms.map((a) => a.id) : [])));
      // Bond anchors are relative (shapes) or unused (atoms, always [0, 0]), so bonds need no update.
      return {
        ...doc,
        templates: movesShapes ? doc.templates.map((t) => (ids.has(t.id) ? { ...t, x: t.x + dx, y: t.y + dy } : t)) : doc.templates,
        ...(movesMolecules && {
          molecules: doc.molecules!.map((m) => (mols.has(m.id)
            ? { ...m, atoms: m.atoms.map((a) => ({ ...a, x: a.x + dx, y: a.y + dy })) } : m)),
          ...(doc.sgroups && { sgroups: doc.sgroups.map((g) => (atoms.has(sgroupAtoms(g)[0]) ? moveSGroup(g, action.delta) : g)) }),
        }),
      };
    }

    case 'moveLabel': {
      if (!doc.labels.some((l) => l.id === action.id)) return doc;
      return {
        ...doc,
        labels: doc.labels.map((l) =>
          l.id === action.id ? { ...l, offset: [l.offset[0] + action.delta[0], l.offset[1] + action.delta[1]] } : l),
      };
    }

    case 'deleteItems': {
      const mols = new Set(action.molecules ?? []);
      const removedMols = (doc.molecules ?? []).filter((m) => mols.has(m.id));
      // Shape ids and the atom ids of deleted molecules: a bond with an end on any of them goes too.
      const nodes = new Set([...action.templates, ...removedMols.flatMap((m) => m.atoms.map((a) => a.id))]);
      const bonds = new Set(action.bonds);
      const labels = new Set(action.labels);
      const keepBond = (b: Bond) => !bonds.has(b.id) && !nodes.has(b.from.node) && !nodes.has(b.to.node);
      const templates = doc.templates.filter((t) => !nodes.has(t.id));
      const nextBonds = doc.bonds.filter(keepBond);
      const nextLabels = doc.labels.filter((l) => !labels.has(l.id) && !nodes.has(l.node));
      if (templates.length === doc.templates.length && nextBonds.length === doc.bonds.length
        && nextLabels.length === doc.labels.length && removedMols.length === 0) return doc;
      const { stereo, sgroups, links, ...rest } = doc;
      const bondIds = new Set([...nextBonds, ...(doc.molecules ?? []).flatMap((m) => m.bonds)].map((b) => b.id));
      const same = (id: string) => id;
      const nextSGroups = sgroups?.filter((g) => !nodes.has(sgroupAtoms(g)[0]))
        .map((g) => mapSGroup(g, { atom: same, bond: (id) => (bondIds.has(id) ? id : undefined), group: same }));
      // A link node's atoms are all in one molecule.
      const nextLinks = links?.filter((l) => !nodes.has(l.atoms[0]));
      const nextStereo = stereo?.map((g) => ({ ...g, atoms: g.atoms.filter((id) => !nodes.has(id)) })).filter((g) => g.atoms.length > 0);
      return {
        ...rest, templates, bonds: nextBonds, labels: nextLabels,
        ...(removedMols.length > 0 && { molecules: doc.molecules!.filter((m) => !mols.has(m.id)) }),
        ...(nextStereo?.length && { stereo: nextStereo }),
        ...(nextSGroups?.length && { sgroups: nextSGroups }),
        ...(nextLinks?.length && { links: nextLinks }),
      };
    }

    case 'connect': {
      if (action.from.node === action.to.node) return doc;
      const fromAtom = isAtom(doc, action.from.node);
      const toAtom = isAtom(doc, action.to.node);
      // Atom–atom bonds belong to the molecule's chemistry, which the editor never changes.
      if (fromAtom && toAtom) return doc;
      if (isLockedR(doc, action.from.node) || isLockedR(doc, action.to.node)) return doc;
      // An atom end has no anchor: it is always the atom centre.
      const from: BondEnd = fromAtom ? { node: action.from.node, anchor: [0, 0] } : action.from;
      const to: BondEnd = toAtom ? { node: action.to.node, anchor: [0, 0] } : action.to;
      const existing = doc.bonds.find((b) =>
        (b.from.node === from.node && b.to.node === to.node) || (b.from.node === to.node && b.to.node === from.node));
      if (existing) {
        if (existing.type === action.bondType) return doc;
        return { ...doc, bonds: doc.bonds.map((b) => (b === existing ? { ...b, type: action.bondType } : b)) };
      }
      return {
        ...doc, bonds: [...doc.bonds, { id: action.id, type: action.bondType, from, to }],
        ...(doc.sgroups && { sgroups: doc.sgroups.map((g) => addCrossingBond(g, [from.node, to.node], action.id)) }),
      };
    }

    case 'setBondType': {
      const bond = doc.bonds.find((b) => b.id === action.id);
      if (!bond || bond.type === action.bondType) return doc;
      return { ...doc, bonds: doc.bonds.map((b) => (b === bond ? { ...b, type: action.bondType } : b)) };
    }

    case 'clickBond': {
      const bond = doc.bonds.find((b) => b.id === action.id);
      if (!bond) return doc;
      let next: Bond;
      if (action.tool === 'single' && CYCLE.includes(bond.type)) {
        next = { ...bond, type: CYCLE[(CYCLE.indexOf(bond.type) + 1) % CYCLE.length] };
      } else if (action.tool === bond.type && STEREO.includes(bond.type)) {
        next = { ...bond, from: bond.to, to: bond.from };
      } else if (action.tool === bond.type) {
        return doc;
      } else {
        next = { ...bond, type: action.tool };
      }
      return { ...doc, bonds: doc.bonds.map((b) => (b === bond ? next : b)) };
    }

    case 'setLabel': {
      const existing = doc.labels.find((l) => l.node === action.node);
      const blank = action.runs.every((r) => r.text.trim() === '');
      if (blank) {
        return existing ? { ...doc, labels: doc.labels.filter((l) => l !== existing) } : doc;
      }
      if (existing) {
        return { ...doc, labels: doc.labels.map((l) => (l === existing ? { ...l, runs: action.runs } : l)) };
      }
      const node = doc.templates.find((t) => t.id === action.node);
      if (!node) return doc;
      return {
        ...doc,
        labels: [...doc.labels, { id: action.id, node: action.node, offset: defaultLabelOffset(node), runs: action.runs }],
      };
    }
  }
}
