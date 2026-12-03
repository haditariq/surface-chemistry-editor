import { describe, it, expect } from 'vitest';
import { atomLabelParts, labelPullback, moleculeDrawing } from '../../src/geometry/moleculeDrawing';
import type { MolAtom, MolBond, Molecule } from '../../src/model/types';

const atom = (id: string, symbol: string, x: number, y: number, charge = 0): MolAtom => ({ id, symbol, x, y, z: 0, charge, tail: '' });
const molBond = (id: string, a: string, b: string, code = 1, stereo = 0): MolBond => ({ id, a, b, code, stereo, tail: '' });
const mol = (atoms: MolAtom[], bonds: MolBond[] = []): Molecule => ({ id: 'm1', atoms, bonds, props: [] });

const ethanol = mol(
  [atom('c1', 'C', 0, 0), atom('c2', 'C', 1, 0), atom('o', 'O', 2, 0)],
  [molBond('b1', 'c1', 'c2'), molBond('b2', 'c2', 'o')],
);
const ammonium = mol([atom('n', 'N', 0, 0, 1)]);
const methane = mol([atom('c', 'C', 0, 0)]);

describe('moleculeDrawing', () => {
  it('labels O as OH and the end carbon as CH3 in ethanol, and leaves the middle carbon bare', () => {
    const { labels } = moleculeDrawing(ethanol);
    expect(labels).toEqual([{ atom: 'c1', at: [0, 0], text: 'CH3', charge: '' }, { atom: 'o', at: [2, 0], text: 'OH', charge: '' }]);
  });
  // Ketcher and Indigo label a carbon with one bond (a terminal carbon), as Chemotion shows it.
  describe('terminal carbons', () => {
    const texts = (m: Molecule, ext = new Map<string, number>(), noH = false, count?: Map<string, number>) =>
      Object.fromEntries(moleculeDrawing(m, 2000, ext, noH, count).labels.map((l) => [l.atom, l.text]));
    it('labels both methyls of an isopropyl group CH3 and leaves the CH bare', () => {
      const ipr = mol([atom('r', 'C', 0, 0), atom('ch', 'C', 1, 0), atom('m1', 'C', 1.5, 0.87), atom('m2', 'C', 1.5, -0.87)],
        [molBond('b1', 'r', 'ch'), molBond('b2', 'ch', 'm1'), molBond('b3', 'ch', 'm2')]);
      expect(texts(ipr)).toEqual({ r: 'CH3', m1: 'CH3', m2: 'CH3' });
    });
    it('labels a terminal carbon on a double bond CH2 and on a triple bond CH', () => {
      expect(texts(mol([atom('a', 'C', 0, 0), atom('o', 'O', 1, 0)], [molBond('b', 'a', 'o', 2)]))).toEqual({ a: 'CH2', o: 'O' });
      expect(texts(mol([atom('a', 'C', 0, 0), atom('n', 'N', 1, 0)], [molBond('b', 'a', 'n', 3)]))).toEqual({ a: 'CH', n: 'N' });
    });
    it('counts a bond to a shape: one molecule bond plus one shape bond is not terminal', () => {
      const c = mol([atom('c', 'C', 0, 0), atom('o', 'O', 1, 0)], [molBond('b', 'c', 'o')]);
      expect(texts(c, new Map([['c', 1]]))).toEqual({ o: 'OH' });
    });
    it('a carbon bonded to two shapes and nothing else is not terminal', () => {
      expect(texts(mol([atom('c', 'C', 0, 0)]), new Map([['c', 2]]), false, new Map([['c', 2]]))).toEqual({});
    });
    it('draws a terminal carbon as C without H in a query drawing', () => {
      const ipr = mol([atom('a', 'C', 0, 0), atom('b', 'C', 1, 0), atom('c', 'C', 2, 0)], [molBond('b1', 'a', 'b'), molBond('b2', 'b', 'c')]);
      expect(texts(ipr, new Map(), true)).toEqual({ a: 'C', c: 'C' });
    });
  });
  it('shows NH4+ for ammonium and an isolated C as CH4', () => {
    expect(moleculeDrawing(ammonium).labels[0]).toMatchObject({ text: 'NH4', charge: '+' });
    expect(moleculeDrawing(methane).labels[0].text).toBe('CH4');
  });
  it('pulls bond ends back to the label box at labelled atoms only', () => {
    const line = moleculeDrawing(ethanol).prims.filter((p) => p.kind === 'line') as Array<{ a: [number, number]; b: [number, number] }>;
    // 'OH': 2 normal chars x 0.6 em (em = 13/40) = 0.39 wide; half-width 0.195 + 0.1 margin = 0.295.
    expect(line.at(-1)!.a).toEqual([1, 0]);
    expect(line.at(-1)!.b[0]).toBeCloseTo(1.705, 9);
    expect(line.at(-1)!.b[1]).toBeCloseTo(0, 9);
    // c1 is a terminal CH3 (pulled back), c2 is bare (not pulled back)
    expect(line[0].a[0]).toBeGreaterThan(0);
    expect(line[0].b).toEqual([1, 0]);
  });
  it('adjusts valence by the charge: C loses |q|, N/P/S/O gain +q, N/O/S/P lose |q|', () => {
    expect(moleculeDrawing(mol([atom('c', 'C', 0, 0, 1)])).labels[0]).toMatchObject({ text: 'CH3', charge: '+' });
    expect(moleculeDrawing(mol([atom('o', 'O', 0, 0, -2)])).labels[0]).toMatchObject({ text: 'O', charge: '2\u2212' });
    expect(moleculeDrawing(mol([atom('o', 'O', 0, 0, 1)])).labels[0]).toMatchObject({ text: 'OH3', charge: '+' }); // H3O+
    expect(moleculeDrawing(mol([atom('f', 'Fe', 0, 0, 2)])).labels[0]).toMatchObject({ text: 'Fe', charge: '2+' });
    expect(moleculeDrawing(mol([atom('o', 'O', 0, 0, -1)])).labels[0]).toMatchObject({ text: 'OH', charge: '\u2212' }); // hydroxide
  });
  it('counts dative and hydrogen bond codes (9, 10) as order 0', () => {
    const m = mol([atom('n', 'N', 0, 0), atom('b', 'B', 1, 0)], [molBond('d', 'n', 'b', 9)]);
    expect(moleculeDrawing(m).labels[0]).toMatchObject({ atom: 'n', text: 'NH3' });
  });
  it('short bonds between labelled atoms keep their direction and a positive length', () => {
    const oh = mol([atom('o', 'O', 0, 0), atom('h', 'H', 0.5, 0)], [molBond('b', 'o', 'h')]);
    const [l] = moleculeDrawing(oh).prims as Array<{ a: [number, number]; b: [number, number] }>;
    expect(l.b[0] - l.a[0]).toBeGreaterThan(0);
    expect(l.a[0]).toBeCloseTo(0.2, 9); // 'OH' box (0.295) capped at len/2 - 0.05
    expect(l.b[0]).toBeCloseTo(0.5 - 0.1975, 9); // 'H' box: 0.195/2 + 0.1, under the cap
    const wedge = mol([atom('o', 'O', 0, 0), atom('n', 'N', 0.5, 0)], [molBond('b', 'o', 'n', 1, 1)]);
    const [p] = moleculeDrawing(wedge).prims;
    expect(p.kind).toBe('polygon');
    const pts = (p as { pts: [number, number][] }).pts;
    expect(pts[0][0]).toBeLessThan(pts[1][0]); // tip at the O side, base towards N
  });
  it('bonds to shapes (external) count for implicit H and make an atom non-isolated', () => {
    const o = mol([atom('c', 'C', 0, 0), atom('o', 'O', 1, 0)], [molBond('b', 'c', 'o')]);
    expect(moleculeDrawing(o, 2000, new Map([['o', 1]])).labels.filter((l) => l.atom === 'o')).toEqual([{ atom: 'o', at: [1, 0], text: 'O', charge: '' }]);
    // a carbon whose only bond goes to a shape is terminal, as the R# it is saved as makes it in Ketcher
    expect(moleculeDrawing(mol([atom('c', 'C', 0, 0)]), 2000, new Map([['c', 1]])).labels.map((l) => l.text)).toEqual(['CH3']);
    // an external bond of order 0 (dative) still makes the atom non-isolated (CH4, not an isolated C)
    expect(moleculeDrawing(mol([atom('c', 'C', 0, 0)]), 2000, new Map([['c', 0]])).labels.map((l) => l.text)).toEqual(['CH4']);
  });
  it('counts aromatic bonds as 1.5 and floors the sum', () => {
    // N with two aromatic bonds: 3 − floor(3) = 0 H (pyridine N)
    const m = mol([atom('x', 'C', -1, 0), atom('n', 'N', 0, 0), atom('y', 'C', 1, 0)], [molBond('b1', 'x', 'n', 4), molBond('b2', 'n', 'y', 4)]);
    expect(moleculeDrawing(m).labels.filter((l) => l.atom === 'n')).toEqual([{ atom: 'n', at: [0, 0], text: 'N', charge: '' }]);
    // C=O: O has no H
    const co = mol([atom('c', 'C', 0, 0), atom('o', 'O', 1, 0)], [molBond('b', 'c', 'o', 2)]);
    expect(moleculeDrawing(co).labels.find((l) => l.atom === 'o')!.text).toBe('O');
  });
  it('draws the bond type by version and falls back to single', () => {
    const two = (code: number, stereo: number) => mol([atom('a', 'C', 0, 0), atom('b', 'C', 1, 0)], [molBond('b', 'a', 'b', code, stereo)]);
    expect(moleculeDrawing(two(2, 0)).prims).toHaveLength(2); // double
    // stereo 6 is a V2000 down wedge (7 hashes); cfg 3 in V3000
    expect(moleculeDrawing(two(1, 6)).prims).toHaveLength(7);
    expect(moleculeDrawing(two(1, 3), 3000).prims).toHaveLength(7);
    // both terminal CH3 labels pull the ends back, so check the kind only
    expect(moleculeDrawing(two(42, 0)).prims).toMatchObject([{ kind: 'line' }]);
  });
});

describe('atomLabelParts', () => {
  const lbl = (text: string, charge = '') => ({ atom: 'x', at: [0, 0] as [number, number], text, charge });
  it('NH2+ -> NH, subscript 2, superscript + measured from the normal baseline', () => {
    expect(atomLabelParts(lbl('NH2', '+'))).toEqual([
      { text: 'NH' },
      { text: '2', small: true, dy: '0.3em' },
      { text: '+', small: true, dy: '-0.9em' },
    ]);
  });
  it('OH is one normal part', () => {
    expect(atomLabelParts(lbl('OH'))).toEqual([{ text: 'OH' }]);
  });
  it('O 2- -> O, superscript 2-', () => {
    expect(atomLabelParts(lbl('O', '2\u2212'))).toEqual([{ text: 'O' }, { text: '2\u2212', small: true, dy: '-0.6em' }]);
  });
  it('NH4 without charge -> NH, subscript 4', () => {
    expect(atomLabelParts(lbl('NH4'))).toEqual([{ text: 'NH' }, { text: '4', small: true, dy: '0.3em' }]);
  });
});

describe('label-box pull-back', () => {
  const em = 13 / 40;
  // NH2+: 'NH' normal (2 x 0.6 em) + '2' and '+' small (2 x 0.6 x 0.7 em); margin 0.1 each side.
  const hw = (2 * 0.6 * em + 2 * 0.6 * 0.7 * em) / 2 + 0.1;
  const hh = 0.5 * em + 0.1;
  const nh2 = mol(
    // cl and cu get a second neighbour each so they stay bare (not terminal)
    [atom('cl', 'C', -1, 0), atom('n', 'N', 0, 0, 1), atom('cu', 'C', 0, 1), atom('xl', 'C', -2, 0), atom('xu', 'C', 0, 2)],
    [molBond('h', 'cl', 'n'), molBond('v', 'n', 'cu'), molBond('x1', 'cl', 'xl'), molBond('x2', 'cu', 'xu')],
  );
  it('labelPullback is the distance to the label box edge along dir', () => {
    const l = { atom: 'n', at: [0, 0] as [number, number], text: 'NH2', charge: '+' };
    expect(labelPullback(l, [1, 0])).toBeCloseTo(hw, 9);
    expect(labelPullback(l, [0, -1])).toBeCloseTo(hh, 9);
    expect(labelPullback(l, [Math.SQRT1_2, Math.SQRT1_2])).toBeCloseTo(hh * Math.SQRT2, 9);
  });
  it('a horizontal bond stops beyond the + of NH2+, a vertical one at the half-height', () => {
    const { labels, prims } = moleculeDrawing(nh2);
    expect(labels.filter((l) => l.atom === 'n')).toEqual([{ atom: 'n', at: [0, 0], text: 'NH2', charge: '+' }]);
    const [h, v] = prims as Array<{ a: [number, number]; b: [number, number] }>;
    expect(h.a).toEqual([-1, 0]);
    expect(-h.b[0]).toBeGreaterThanOrEqual(hw - 1e-9);
    expect(h.b[0]).toBeCloseTo(-hw, 9);
    expect(v.a[1]).toBeCloseTo(hh, 9);
    expect(v.a[0]).toBeCloseTo(0, 9);
  });
});
