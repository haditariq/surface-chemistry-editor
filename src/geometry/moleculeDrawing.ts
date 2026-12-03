import { bondTypeFromV2000, bondTypeFromV3000 } from '../model/bondTypes';
import { atomMarks } from '../model/atomColumns';
import type { AtomMarks } from '../model/atomColumns';
import { implicitH, listLabel, LOCKED_R, symbolList } from '../model/elements';
import type { BondType, MolAtom, MolBond, Molecule, MolProp, Vec } from '../model/types';
import { bondPrimitives } from './bondShapes';
import type { Prim } from './bondShapes';

/**
 * A text label at an atom: symbol plus implicit H (e.g. 'OH', 'NH4') and a charge mark ('', '+', '2−'), and for
 * isotopes and radicals a mass number ('13') and a radical mark (see RADICAL). `plain` marks an atom alias: its
 * text is drawn as it is (no H-count subscript).
 */
export interface AtomLabel { atom: string; at: Vec; text: string; charge: string; mass?: string; radical?: string; plain?: boolean }

/** One run of an atom label: normal text, or a small (70% font) subscript/superscript raised or lowered by `dy`. */
export interface AtomLabelPart { text: string; dy?: string; small?: boolean }

/** Subscript drop and superscript rise, in em of the small font (all shifted parts are small, so they add up). */
const SUB_EM = 0.3;
const SUP_EM = 0.6;

/**
 * How an atom label is drawn, shared by the canvas and the SVG export: the mass number as a superscript, the
 * symbol and 'H' normal, the H count as a subscript, then the radical and charge as one superscript. Uses dy, not baseline-shift (Firefox ignores baseline-shift in
 * SVG). dy is relative, so the superscript after a subscript also undoes the subscript drop. The H count is
 * always the end of `text`, so normal text never follows a subscript.
 */
export function atomLabelParts(label: AtomLabel): AtomLabelPart[] {
  // Only an H count is a subscript: a pseudo atom such as R1, and an alias such as CH3, keep their digits.
  const m = label.plain ? null : /^(\D*H)(\d+)$/.exec(label.text);
  const parts: AtomLabelPart[] = [];
  if (label.mass) {
    parts.push({ text: label.mass, small: true, dy: `${(-SUP_EM).toFixed(1)}em` });
    parts.push({ text: m ? m[1] : label.text, dy: `${(SUP_EM * SMALL).toFixed(2)}em` }); // back down, in em of the normal font
  } else parts.push({ text: m ? m[1] : label.text });
  if (m) parts.push({ text: m[2], small: true, dy: `${SUB_EM.toFixed(1)}em` });
  const sup = (label.radical ?? '') + label.charge;
  if (sup) parts.push({ text: sup, small: true, dy: `${(-(SUP_EM + (m ? SUB_EM : 0))).toFixed(1)}em` });
  return parts;
}

/** Label font size in world units (13 px at 40 px per unit, as drawn by the canvas and the SVG export). */
const LABEL_EM = 13 / 40;
/** Estimated advance of one character, in em; small parts are drawn at 70%. */
const CHAR_EM = 0.6;
const SMALL = 0.7;
/** Clear space between a label's estimated box and the bond end, in world units. */
const LABEL_MARGIN = 0.1;

/**
 * How far (world units) a bond leaving a labelled atom along unit vector `dir` stops short of the atom: the
 * distance from the atom to the edge of the label's box (estimated from atomLabelParts, centred on the atom,
 * plus LABEL_MARGIN on every side).
 */
export function labelPullback(label: AtomLabel, dir: Vec): number {
  const width = atomLabelParts(label).reduce((w, p) => w + p.text.length * CHAR_EM * LABEL_EM * (p.small ? SMALL : 1), 0);
  const hw = width / 2 + LABEL_MARGIN;
  const hh = LABEL_EM / 2 + LABEL_MARGIN;
  const dx = Math.abs(dir[0]); const dy = Math.abs(dir[1]);
  return Math.min(dx === 0 ? Infinity : hw / dx, dy === 0 ? Infinity : hh / dy);
}

const MINUS = '−';

/** Bond order of a molecule bond code: aromatic 1.5, dative (9) and hydrogen (10) bonds 0, unknown codes 1. */
function bondOrder(code: number): number {
  if (code === 2 || code === 3) return code;
  if (code === 4) return 1.5; // aromatic
  if (code === 9 || code === 10) return 0; // dative, hydrogen
  return 1;
}

const TYPE_ORDER: Record<BondType, number> = {
  single: 1, singleUp: 1, singleDown: 1, singleUpDown: 1, any: 1,
  double: 2, doubleCisTrans: 2, triple: 3,
  aromatic: 1.5, singleAromatic: 1.5, doubleAromatic: 1.5, singleDouble: 1.5,
  dative: 0, hydrogen: 0,
};

/** Bond order a shape–atom bond of this type adds to the atom's implicit-H count. */
export function bondTypeOrder(type: BondType): number {
  return TYPE_ORDER[type];
}

/** Radical mark by M  RAD code: singlet, doublet, triplet. */
const RADICAL: Record<number, string> = { 1: ':', 2: '•', 3: '••' };
/** Valences a radical uses, by M  RAD code. */
const RADICAL_ELECTRONS: Record<number, number> = { 1: 2, 2: 1, 3: 2 };

function chargeText(charge: number): string {
  if (charge === 0) return '';
  const sign = charge > 0 ? '+' : MINUS;
  const n = Math.abs(charge);
  return n === 1 ? sign : `${n}${sign}`;
}

const QUERY_SYMBOLS = new Set(['A', 'Q', 'X']);
const V3000_QUERY = /(?:^| )(?:RBCNT|SUBST|UNSAT)=/;

/**
 * Whether a drawing has query features: the atoms A, Q, X, an atom list, a ring bond, substitution or unsaturation
 * count, or a custom query. Indigo then draws no implicit H on any atom, and neither does this editor.
 * *, G, pseudo atoms, R-group numbers and attachment points are not queries in this sense.
 */
export function queryDrawing(molecules: Molecule[] = []): boolean {
  return molecules.some((m) => m.props.some((p) => p.kind === 'RBC' || p.kind === 'SUB' || p.kind === 'UNS')
    || m.atoms.some((a) => QUERY_SYMBOLS.has(a.symbol) || a.list !== undefined || symbolList(a.symbol) !== null
      || a.smarts !== undefined || V3000_QUERY.test(a.tail)));
}

/** Implicit H on an atom, following Indigo (see implicitH). `external` is the summed order of its bonds to shapes. */
function hCount(atom: MolAtom, bonds: MolBond[], external: number, marks: AtomMarks): number {
  const order = Math.floor(bonds.reduce((s, b) => s + bondOrder(b.code), external));
  if (marks.valence !== undefined) return Math.max(0, marks.valence - order);
  const used = order + (RADICAL_ELECTRONS[marks.radical ?? 0] ?? 0);
  // Aromatic bonds don't say which higher valence a S or P uses, so only its lowest one gives H (thiophene: none).
  if (atom.symbol !== 'C' && bonds.some((b) => b.code === 4)) return Math.max(0, implicitH(atom.symbol, atom.charge, 0) - used);
  return implicitH(atom.symbol, atom.charge, used);
}

function drawType(bond: MolBond, version: 2000 | 3000): BondType {
  const t = version === 3000 ? bondTypeFromV3000(bond.code, bond.stereo) : bondTypeFromV2000(bond.code, bond.stereo);
  return t ?? 'single';
}

/**
 * The pull-back `want` (from labelPullback) capped on a bond of length `len`, so the drawn bond never vanishes
 * or flips: 0.05 units are always left, and with both ends pulled each end gets at most half.
 */
export function labelPull(want: number, len: number, bothEnds: boolean): number {
  const room = (bothEnds ? len / 2 : len) - 0.05;
  return Math.max(0, Math.min(want, room));
}

/** Unit vector from p to q ([0, 0] when they coincide). */
function unit(p: Vec, q: Vec): Vec {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  return len === 0 ? [0, 0] : [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
}

/** p moved `d` units toward q. */
function pullToward(p: Vec, q: Vec, d: number): Vec {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (d <= 0 || len === 0) return p;
  return [p[0] + ((q[0] - p[0]) * d) / len, p[1] + ((q[1] - p[1]) * d) / len];
}

/**
 * The text an atom is drawn with: its symbol, an atom list as Indigo draws it, or an R# with its R-group numbers
 * (M  RGP in V2000, RGROUPS in the V3000 tail) as R1,R4.
 */
function displaySymbol(a: MolAtom, props: MolProp[]): string {
  const list = a.list ?? symbolList(a.symbol);
  if (list) return listLabel(list);
  if (a.symbol !== LOCKED_R) return a.symbol;
  const v3000 = /(?:^| )RGROUPS=\(\d+((?: \d+)+)\)(?= |$)/.exec(a.tail)?.[1].trim().split(' ').map(Number) ?? [];
  const groups = [...new Set([...props.filter((p) => p.kind === 'RGP').map((p) => p.value), ...v3000])].sort((x, y) => x - y);
  return groups.length ? groups.map((n) => `R${n}`).join(',') : a.symbol;
}

/**
 * The label of atom `a`, or null when it is drawn bare: an uncharged carbon with two or more bonds (in the molecule
 * or to shapes), no isotope or radical, and the H count its bonds imply. A carbon with one bond (terminal) is
 * labelled, as Ketcher and Indigo draw it (CH3, CH2, CH). `bonds` and `props` are the atom's own.
 */
function labelFor(a: MolAtom, bonds: MolBond[], props: MolProp[], version: 2000 | 3000, external: Map<string, number>, noImplicitH: boolean, externalCount?: Map<string, number>): AtomLabel | null {
  // An alias replaces the label, as Ketcher draws it: its own text, no implicit H. An empty alias changes nothing.
  if (a.alias) return { atom: a.id, at: [a.x, a.y], text: a.alias, charge: chargeText(a.charge), plain: true };
  const marks = atomMarks(a, props, version);
  const order = external.get(a.id) ?? 0;
  const h = noImplicitH ? 0 : hCount(a, bonds, order, marks);
  const radical = RADICAL[marks.radical ?? 0];
  const degree = bonds.length + (externalCount?.get(a.id) ?? (external.has(a.id) ? 1 : 0));
  const bare = a.symbol === 'C' && a.charge === 0 && degree >= 2
    && marks.mass === undefined && radical === undefined
    && (marks.valence === undefined || noImplicitH || h === hCount(a, bonds, order, {}));
  if (bare) return null;
  return {
    atom: a.id, at: [a.x, a.y], text: h === 0 ? displaySymbol(a, props) : `${a.symbol}H${h === 1 ? '' : h}`, charge: chargeText(a.charge),
    ...(marks.mass !== undefined && { mass: String(marks.mass) }),
    ...(radical !== undefined && { radical }),
  };
}

/** The label moleculeDrawing draws for one atom of m (null when bare or not in m); for shape–atom bond ends. */
export function moleculeAtomLabel(m: Molecule, atomId: string, version: 2000 | 3000, external: Map<string, number>, noImplicitH = false, externalCount?: Map<string, number>): AtomLabel | null {
  const a = m.atoms.find((x) => x.id === atomId);
  if (!a) return null;
  return labelFor(a, m.bonds.filter((b) => b.a === atomId || b.b === atomId), m.props.filter((p) => p.atom === atomId), version, external, noImplicitH, externalCount);
}

/**
 * Bond primitives and atom labels of a molecule in world units, shared by the canvas and the SVG export.
 * `version` is the CTAB version of the file the molecule came from (the doc's `source.version`); it decides
 * how a bond's code and stereo/CFG map to a drawn bond type, and where an atom's isotope, radical and valence
 * are stored. Unknown codes draw as single bonds.
 * `external` maps atom id -> summed order of the shape–atom bonds (Doc.bonds) ending on it (see
 * `externalBondOrders`); those count for implicit H, and an atom listed there is not isolated.
 * `noImplicitH` (see queryDrawing) draws every atom without implicit H.
 * `externalCount` maps atom id -> number of those shape–atom bonds (see `externalBondCounts`); without it an atom
 * in `external` counts one.
 * `primBonds[i]` is the id of the molecule bond that `prims[i]` draws (the SVG export tags each line with it).
 */
export function moleculeDrawing(m: Molecule, version: 2000 | 3000 = 2000, external: Map<string, number> = new Map(), noImplicitH = false, externalCount?: Map<string, number>): { prims: Prim[]; labels: AtomLabel[]; primBonds: string[] } {
  const byId = new Map(m.atoms.map((a) => [a.id, a]));
  const bondsOf = new Map<string, MolBond[]>(m.atoms.map((a) => [a.id, []]));
  for (const b of m.bonds) { bondsOf.get(b.a)?.push(b); bondsOf.get(b.b)?.push(b); }
  const propsOf = new Map<string, MolProp[]>();
  for (const p of m.props) propsOf.set(p.atom, [...(propsOf.get(p.atom) ?? []), p]);

  const labels: AtomLabel[] = [];
  const labelOf = new Map<string, AtomLabel>();
  for (const a of m.atoms) {
    const l = labelFor(a, bondsOf.get(a.id)!, propsOf.get(a.id) ?? [], version, external, noImplicitH, externalCount);
    if (!l) continue;
    labelOf.set(a.id, l);
    labels.push(l);
  }

  const prims: Prim[] = [];
  const primBonds: string[] = [];
  for (const b of m.bonds) {
    const from = byId.get(b.a);
    const to = byId.get(b.b);
    if (!from || !to) continue;
    const p: Vec = [from.x, from.y];
    const q: Vec = [to.x, to.y];
    const la = labelOf.get(from.id);
    const lb = labelOf.get(to.id);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const pa = la ? labelPull(labelPullback(la, unit(p, q)), len, !!lb) : 0;
    const pb = lb ? labelPull(labelPullback(lb, unit(q, p)), len, !!la) : 0;
    const drawn = bondPrimitives(drawType(b, version), pullToward(p, q, pa), pullToward(q, p, pb));
    prims.push(...drawn);
    for (let i = 0; i < drawn.length; i++) primBonds.push(b.id);
  }
  return { prims, labels, primBonds };
}
