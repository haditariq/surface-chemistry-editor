import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { atomLabelParts, labelPullback, moleculeAtomLabel, moleculeDrawing } from '../../src/geometry/moleculeDrawing';
import { defaultMass } from '../../src/model/elements';
import type { MolAtom, MolBond, Molecule, MolProp } from '../../src/model/types';

const ref = JSON.parse(readFileSync('tests/fixtures/indigo-atoms.json', 'utf8')) as { h: Record<string, string>; mass: Record<string, number> };

/** V2000 atom tail (the line from col 35): mass difference, charge code and valence columns. */
const tail2 = ({ mass = 0, code = 0, valence = 0 } = {}) =>
  `${String(mass).padStart(2)}${String(code).padStart(3)}  0  0  0${String(valence).padStart(3)}  0  0  0  0  0  0`;
const atom = (id: string, symbol: string, x = 0, over: Partial<MolAtom> = {}): MolAtom => ({ id, symbol, x, y: 0, z: 0, charge: 0, tail: tail2(), ...over });
const bond = (id: string, a: string, b: string, code = 1): MolBond => ({ id, a, b, code, stereo: 0, tail: '' });
const mol = (atoms: MolAtom[], bonds: MolBond[] = [], props: MolProp[] = []): Molecule => ({ id: 'm1', atoms, bonds, props });
/** Atom 'x' with n single bonds to carbons. */
const withBonds = (x: MolAtom, n: number, props: MolProp[] = []) => mol(
  [x, ...Array.from({ length: n }, (_, i) => atom(`c${i}`, 'C', i + 1))],
  Array.from({ length: n }, (_, i) => bond(`b${i}`, 'x', `c${i}`)), props,
);
const label = (m: Molecule, version: 2000 | 3000 = 2000) => moleculeDrawing(m, version).labels.find((l) => l.atom === 'x');
const rad = (value: number): MolProp => ({ kind: 'RAD', atom: 'x', value });

describe('implicit H matches Indigo', () => {
  it('for every element, charge -3..4, radical and 0-8 single bonds that Indigo accepts', () => {
    const wrong: string[] = []; let checked = 0;
    for (const [key, row] of Object.entries(ref.h)) {
      const [symbol, charge, radical] = key.split('|');
      [...row].forEach((want, n) => {
        // A lone neutral H radical: Indigo adds a second H, but an H atom has no valence left for one.
        if (want === 'x' || (symbol === 'H' && charge === '0' && radical !== '0' && n === 0)) return;
        const text = label(withBonds(atom('x', symbol, 0, { charge: Number(charge) }), n, radical === '0' ? [] : [rad(Number(radical))]))?.text;
        const shown = text === undefined ? null : text === symbol ? 0 : Number(text.slice(symbol.length + 1) || 1);
        if (text === undefined && symbol === 'C' && want === String(4 - n)) { checked++; return; } // a bare carbon
        checked++;
        if (shown !== Number(want)) wrong.push(`${key} with ${n} bonds: ${text}, Indigo ${want}`);
      });
    }
    expect(checked).toBe(2697); // all 2700 cells Indigo accepts, except the 3 lone neutral H radicals
    expect(wrong).toEqual([]);
  });
  it('a chloride counterion has no H, and borohydride has four', () => {
    expect(label(mol([atom('x', 'Cl', 0, { charge: -1 })]))).toMatchObject({ text: 'Cl', charge: '−' });
    expect(label(mol([atom('x', 'B', 0, { charge: -1 })]))).toMatchObject({ text: 'BH4', charge: '−' });
  });
  it('an aromatic S, Se, P or As gets no H, and an aromatic N+ gets one', () => {
    const ring = (symbol: string, charge = 0) => mol([atom('x', symbol, 0, { charge }), atom('a', 'C', 1), atom('b', 'C', 2)], [bond('1', 'x', 'a', 4), bond('2', 'x', 'b', 4)]);
    for (const s of ['S', 'Se', 'P', 'As', 'N', 'O']) expect(label(ring(s))).toMatchObject({ text: s });
    expect(label(ring('N', 1))).toMatchObject({ text: 'NH', charge: '+' });
  });
  it('a valence column sets the H count (15 = zero), without subtracting radicals', () => {
    expect(label(withBonds(atom('x', 'N', 0, { tail: tail2({ valence: 5 }) }), 3))?.text).toBe('NH2');
    expect(label(mol([atom('x', 'Na', 0, { tail: tail2({ valence: 15 }) })]))?.text).toBe('Na');
    expect(label(withBonds(atom('x', 'C', 0, { tail: tail2({ valence: 3 }) }), 1, [rad(2)]))?.text).toBe('CH2');
  });
  it('V3000 VAL= does the same (-1 = zero)', () => {
    expect(label(withBonds(atom('x', 'N', 0, { tail: 'VAL=5' }), 3), 3000)?.text).toBe('NH2');
    expect(label(mol([atom('x', 'Na', 0, { tail: 'VAL=-1' })]), 3000)?.text).toBe('Na');
  });
  it('an atom with an unusual valence is labelled, so the H count can be seen', () => {
    expect(label(withBonds(atom('x', 'C', 0, { tail: tail2({ valence: 2 }) }), 1))?.text).toBe('CH');
  });
});

describe('radicals', () => {
  it('an O radical is O with a dot, not OH', () => {
    expect(label(withBonds(atom('x', 'O'), 1, [rad(2)]))).toEqual({ atom: 'x', at: [0, 0], text: 'O', charge: '', radical: '•' });
  });
  it('singlet and triplet have their own marks, and M  RAD 0 has none', () => {
    expect(label(withBonds(atom('x', 'C'), 2, [rad(1)]))).toMatchObject({ text: 'C', radical: ':' });
    expect(label(withBonds(atom('x', 'C'), 1, [rad(3)]))).toMatchObject({ text: 'CH', radical: '••' });
    expect(label(withBonds(atom('x', 'O'), 1, [rad(0)]))).toEqual({ atom: 'x', at: [0, 0], text: 'OH', charge: '' });
  });
  it('a carbon radical in a chain gets a label', () => {
    expect(label(withBonds(atom('x', 'C'), 2, [rad(2)]))).toMatchObject({ text: 'CH', radical: '•' });
  });
  it('charge code 4 is a doublet, unless M  RAD says otherwise', () => {
    const x = atom('x', 'O', 0, { tail: tail2({ code: 4 }) });
    expect(label(withBonds(x, 1))).toMatchObject({ text: 'O', radical: '•' });
    expect(label(withBonds(x, 0, [rad(3)]))).toMatchObject({ text: 'O', radical: '••' });
  });
  it('V3000 RAD= is read, and V2000 columns are not', () => {
    expect(label(withBonds(atom('x', 'O', 0, { tail: 'RAD=2' }), 1), 3000)).toMatchObject({ text: 'O', radical: '•' });
    expect(label(withBonds(atom('x', 'O', 0, { tail: 'HCOUNT=1 RAD=2 ATTCHPT=1' }), 1), 3000)).toMatchObject({ radical: '•' });
  });
});

describe('isotopes', () => {
  it('M  ISO is the mass number, and a labelled carbon shows its H', () => {
    expect(label(withBonds(atom('x', 'C'), 2, [{ kind: 'ISO', atom: 'x', value: 13 }]))).toEqual({ atom: 'x', at: [0, 0], text: 'CH2', charge: '', mass: '13' });
  });
  it('a V2000 mass column is added to the default mass, and M  ISO wins over it', () => {
    const x = atom('x', 'C', 0, { tail: tail2({ mass: 1 }) });
    expect(label(withBonds(x, 1))).toMatchObject({ mass: '13' });
    expect(label(withBonds(atom('x', 'Cl', 0, { tail: tail2({ mass: 1 }) }), 1))).toMatchObject({ mass: '36' });
    expect(label(withBonds(atom('x', 'C', 0, { tail: tail2({ mass: -2 }) }), 1))).toMatchObject({ mass: '10' });
    expect(label(withBonds(x, 1, [{ kind: 'ISO', atom: 'x', value: 14 }]))).toMatchObject({ mass: '14' });
  });
  it('V3000 MASS= is the mass number', () => {
    expect(label(withBonds(atom('x', 'C', 0, { tail: 'MASS=13' }), 1), 3000)).toMatchObject({ mass: '13', text: 'CH3' });
  });
  it('default masses are the ones Indigo uses', () => {
    for (const [symbol, mass] of Object.entries(ref.mass)) expect([symbol, defaultMass(symbol)]).toEqual([symbol, mass]);
    expect(defaultMass('R#')).toBeUndefined();
  });
  it('D and T stay as they are', () => {
    expect(label(withBonds(atom('x', 'D'), 1))).toEqual({ atom: 'x', at: [0, 0], text: 'D', charge: '' });
  });
});

describe('how the marks are drawn', () => {
  const l = (over = {}) => ({ atom: 'x', at: [0, 0] as [number, number], text: 'C', charge: '', ...over });
  it('the mass is a superscript before the symbol, which returns to the baseline', () => {
    expect(atomLabelParts(l({ mass: '13', text: 'CH3' }))).toEqual([
      { text: '13', small: true, dy: '-0.6em' }, { text: 'CH', dy: '0.42em' }, { text: '3', small: true, dy: '0.3em' },
    ]);
  });
  it('the radical comes before the charge in one superscript', () => {
    expect(atomLabelParts(l({ text: 'NH2', radical: '•', charge: '+' }))).toEqual([
      { text: 'NH' }, { text: '2', small: true, dy: '0.3em' }, { text: '•+', small: true, dy: '-0.9em' },
    ]);
  });
  it('bonds leave room for the marks', () => {
    expect(labelPullback(l({ mass: '13', radical: '•' }), [1, 0])).toBeGreaterThan(labelPullback(l(), [1, 0]));
  });
  it('a shape bond gets the same label as the drawing', () => {
    const m = withBonds(atom('x', 'O'), 1, [rad(2)]);
    expect(moleculeAtomLabel(m, 'x', 2000, new Map())).toEqual(label(m));
  });
});
