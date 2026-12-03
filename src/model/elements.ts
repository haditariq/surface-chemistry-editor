import type { Doc } from './types';

const SYMBOLS = new Set([
  'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar',
  'K', 'Ca', 'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr',
  'Rb', 'Sr', 'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'I', 'Xe',
  'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu',
  'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn',
  'Fr', 'Ra', 'Ac', 'Th', 'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf', 'Es', 'Fm', 'Md', 'No', 'Lr',
  'Rf', 'Db', 'Sg', 'Bh', 'Hs', 'Mt', 'Ds', 'Rg', 'Cn', 'Nh', 'Fl', 'Mc', 'Lv', 'Ts', 'Og',
  'D', 'T', // deuterium and tritium, as molfiles write them
]);

/** True for the 118 element symbols plus D and T (case-sensitive, as in molfiles). */
export function isElement(symbol: string): boolean {
  return SYMBOLS.has(symbol);
}

/**
 * Shape placeholders: R# (this editor, Ketcher), A (legacy Ketcher workaround) and the other generic
 * query/pseudo symbols. In a file with chemistry, an unmarked placeholder bonded to the chemistry is a locked atom.
 */
const PLACEHOLDER = /^(R#?|R\d+|A|AH|Q|QH|\*|Pol|Mod)?$/;
export const isShapeSymbol = (symbol: string): boolean => PLACEHOLDER.test(symbol);

/** A V3000 atom list written as the symbol: [C,N] or NOT[F,Cl]. */
const V3000_LIST = /^(NOT)?\[([A-Za-z]+(?:,[A-Za-z]+)*)\]$/;

/** The atom list a V3000 symbol stands for; null for any other symbol and for lists of anything but elements. */
export function symbolList(symbol: string): { not: boolean; symbols: string[] } | null {
  const m = V3000_LIST.exec(symbol);
  const symbols = m?.[2].split(',') ?? [];
  return m && symbols.every(isElement) ? { not: Boolean(m[1]), symbols } : null;
}

/**
 * True for a symbol this editor keeps as an atom: an element, a query or pseudo atom (any text without spaces,
 * quotes or brackets, but not a bare NOT), or a V3000 atom list. L also needs its V2000 list, checked by the caller.
 */
export const isAtomSymbol = (symbol: string): boolean =>
  isElement(symbol) || symbolList(symbol) !== null || (/^[^\s"'()[\]]+$/.test(symbol) && symbol !== 'NOT');

/** The atomic number of an element symbol (1 for D and T); undefined for anything else. */
export const atomicNumber = (symbol: string): number | undefined => {
  const i = [...SYMBOLS].indexOf(symbol);
  return i < 0 ? undefined : i < 118 ? i + 1 : 1;
};

/** An atom list as Indigo draws it: [#6,#7] for C or N, [!Mn!Fe!Co] for none of Mn, Fe, Co. */
export const listLabel = ({ not, symbols }: { not: boolean; symbols: string[] }): string =>
  (not ? `[${symbols.map((s) => `!${s}`).join('')}]` : `[${symbols.map((s) => `#${atomicNumber(s)}`).join(',')}]`);

/**
 * The symbol of a locked R# atom: an R# in a molecule that nothing marks as a shape (an R-group site, or a shape
 * whose entry was lost). It is kept as it is, and shapes cannot be bonded to it.
 */
export const LOCKED_R = 'R#';

/** True when id is a locked R# atom of one of the doc's molecules. */
export const isLockedR = (doc: Doc, id: string): boolean =>
  (doc.molecules ?? []).some((m) => m.atoms.some((a) => a.id === id && a.symbol === LOCKED_R));

/** Mass numbers of the 118 elements in order: what a V2000 mass difference is added to (values from Indigo 1.49). */
const MASSES = [
  1, 4, 7, 9, 11, 12, 14, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 40, 39, 40,
  45, 48, 51, 52, 55, 56, 59, 59, 64, 65, 70, 73, 75, 79, 80, 84, 86, 88, 89, 91,
  93, 96, 98, 101, 103, 107, 108, 113, 115, 119, 122, 128, 127, 131, 133, 137, 139, 140, 141, 144,
  145, 150, 152, 157, 159, 163, 165, 167, 169, 173, 175, 179, 181, 184, 186, 190, 192, 195, 197, 201,
  204, 207, 209, 209, 210, 222, 223, 226, 227, 232, 231, 238, 237, 244, 243, 247, 247, 251, 252, 257,
  258, 259, 262, 267, 268, 271, 272, 270, 276, 281, 280, 285, 284, 289, 288, 293, 292, 294,
];
const MASS_OF = new Map([...SYMBOLS].slice(0, MASSES.length).map((s, i) => [s, MASSES[i]]));

/** The mass number a V2000 mass difference is added to; undefined for D, T and anything that isn't an element. */
export const defaultMass = (symbol: string): number | undefined => MASS_OF.get(symbol);

/**
 * Implicit H counts by element and charge (values from Indigo 1.49, which draws Chemotion's server pictures).
 * The digit at index u is the count for an atom that already uses u valences; past the end, or not listed, it is 0.
 */
const IMPLICIT_H: Record<string, Record<number, string>> = {
  H: { 0: '1' },
  Li: { 0: '1' },
  B: { '-2': '1', '-1': '4321', 0: '321', 1: '21', 2: '1' },
  C: { '-3': '1', '-2': '21', '-1': '321', 0: '4321', 1: '321', 2: '21', 3: '1' },
  N: { '-2': '1', '-1': '21', 0: '321', 1: '4321', 2: '321' },
  O: { '-1': '1', 0: '21', 1: '321', 2: '321', 3: '321', 4: '321' },
  F: { 0: '1' },
  Na: { 0: '1' },
  Al: { '-1': '4321', 0: '321', 1: '21', 2: '1' },
  Si: { '-3': '1', '-2': '21', '-1': '32101', 0: '4321', 1: '321', 2: '21', 3: '1' },
  P: { '-3': '01', '-2': '101', '-1': '210001', 0: '32101', 1: '4321', 2: '321', 3: '01', 4: '1' },
  S: { '-3': '101', '-2': '0101', '-1': '1010101', 0: '210101', 1: '32101', 2: '0101', 3: '101', 4: '01' },
  Cl: { 0: '1', 1: '21' },
  K: { 0: '1' },
  Ga: { '-2': '1', '-1': '4321', 0: '321', 1: '21', 2: '1' },
  Ge: { '-3': '1', '-2': '21', '-1': '321', 0: '4321', 1: '321', 2: '21', 3: '1' },
  As: { '-3': '01', '-2': '101', '-1': '2101', 0: '32101', 1: '4321', 2: '321', 3: '01', 4: '1' },
  Se: { '-3': '101', '-2': '0101', '-1': '1010101', 0: '210101', 1: '32101', 2: '0101', 3: '101', 4: '01' },
  Br: { 0: '1', 1: '21' },
  Rb: { 0: '1' },
  In: { '-2': '1', '-1': '4321', 0: '321', 1: '21', 2: '1' },
  Sn: { '-3': '1', '-2': '01', '-1': '101', 0: '2101', 1: '101', 2: '01', 3: '1' },
  Sb: { '-3': '01', '-2': '101', '-1': '2101', 0: '32101', 1: '2101', 2: '321', 3: '01', 4: '1' },
  Te: { '-1': '1', 0: '210101', 1: '321', 2: '21' },
  I: { 0: '1', 1: '21' },
  Cs: { 0: '1' },
  Tl: { '-2': '32101', '-1': '2101', 0: '101', 1: '01', 2: '1' },
  Pb: { '-3': '1', '-2': '01', '-1': '101', 0: '2101', 1: '101', 2: '01', 3: '1' },
  Bi: { '-3': '01', '-2': '101', '-1': '2101', 0: '32101', 1: '2101', 2: '321', 3: '01', 4: '1' },
  Po: { '-3': '101', '-2': '0101', '-1': '1010101', 0: '210101', 1: '32101', 2: '0101', 3: '101', 4: '01' },
  At: { 0: '1', 1: '21' },
  Fr: { 0: '1' },
};

/** Implicit H on an atom with `used` valences taken by its bonds and radical electrons. */
export function implicitH(symbol: string, charge: number, used: number): number {
  return Number(IMPLICIT_H[symbol]?.[charge]?.[used] ?? 0);
}
