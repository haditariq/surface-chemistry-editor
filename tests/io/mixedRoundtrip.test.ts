import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { readMolfile } from '../../src/io/molfileReader';
import { writeMolfile } from '../../src/io/molfileWriter';
import { reduce } from '../../src/model/reducer';
import { mergeDocs } from '../../src/model/merge';
import type { Doc } from '../../src/model/types';
import { chemistry } from './chemistry';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const fixture = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');
// Deterministic ids: t1, t2 / a1 / m1 ...
const counterIds = () => {
  const n: Record<string, number> = {};
  return (p: string) => `${p}${(n[p] = (n[p] ?? 0) + 1)}`;
};
const read = (text: string) => readMolfile(text, catalog, counterIds());

const TAIL = ' 0  0  0  0  0  0  0  0  0  0  0  0';
const twoMolecules: Doc = {
  templates: [], bonds: [], labels: [], source: { version: 2000 },
  molecules: [
    { id: 'm1', atoms: [{ id: 'c1', symbol: 'C', x: 0, y: 0, z: 0, charge: 0, src: 0, tail: TAIL }], bonds: [], props: [] },
    { id: 'm2', atoms: [{ id: 'n1', symbol: 'N', x: 1, y: 0, z: 0, charge: 1, src: 1, tail: TAIL }], bonds: [],
      props: [{ kind: 'CHG', atom: 'n1', value: 1 }] },
  ],
};
const mixedV2000 = read(fixture('mixed_atoms_v2000.mol')).doc;
const withLongV3000Tail: Doc = (() => {
  const d = read(fixture('mixed_atoms_v3000.mol')).doc;
  const tail = `0 ${Array.from({ length: 11 }, (_, i) => `MASS=${13 + i}`).join(' ')}`.padEnd(90, 'X');
  const [m, ...rest] = d.molecules!;
  return { ...d, molecules: [{ ...m, atoms: [{ ...m.atoms[0], tail }, ...m.atoms.slice(1)] }, ...rest] };
})();
const withSdBlock = (block: string) => fixture('mixed_atoms_v2000.mol').replace('$$$$', `${block}\n$$$$`);

describe('writeMolfile mixed files', () => {
  it.each(['mixed_atoms_v2000.mol', 'mixed_atoms_v3000.mol'])('%s round-trips chemistry and shapes', (f) => {
    const src = fixture(f); const out = writeMolfile(read(src).doc);
    expect(chemistry(out)).toEqual(chemistry(src));
    expect(read(out).doc.templates.map((t) => [t.templateId, t.w, t.h])).toEqual(read(src).doc.templates.map((t) => [t.templateId, t.w, t.h]));
    expect(out.includes('V3000')).toBe(f.includes('v3000'));
  });
  it('moving the molecule changes only its coordinates, by exactly the delta', () => {
    const d0 = read(fixture('mixed_atoms_v2000.mol')).doc;
    const d1 = reduce(d0, { type: 'moveNodes', ids: [], molecules: [d0.molecules![0].id], delta: [1.5, -2] });
    const a0 = read(writeMolfile(d0)).doc.molecules![0].atoms; const a1 = read(writeMolfile(d1)).doc.molecules![0].atoms;
    a1.forEach((a, i) => { expect(a.x - a0[i].x).toBeCloseTo(1.5, 4); expect(a.y - a0[i].y).toBeCloseTo(-2, 4); });
  });
  it('renumbers M  CHG when an earlier molecule is deleted', () => {
    // two molecules: m1 = 1 C, m2 = N with M  CHG +1 on it (atom 2 in the file)
    const out = writeMolfile(reduce(twoMolecules, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: ['m1'] }));
    expect(out).toMatch(/^M  CHG  1   1   1$/m);
    expect(chemistry(out).props).toEqual(['CHG|N|1']);
  });
  it('writes a V2000 mixed dative bond as code 9 and reads it back', () => {
    const d = reduce(mixedV2000, { type: 'connect', id: 'bx', from: { node: 't1', anchor: [0, 0] }, to: { node: 'a1', anchor: [0, 0] }, bondType: 'dative' });
    const out = writeMolfile(d);
    expect(out).toContain('V2000'); expect(read(out).doc.bonds.find((b) => b.to.node !== 't1' && b.type === 'dative')).toBeTruthy();
  });
  it('splits long V3000 lines with - and reads them back identically', () => {
    const out = writeMolfile(withLongV3000Tail); // atom tail of 90 chars
    expect(out.split('\n').every((l) => l.length <= 80)).toBe(true);
    expect(chemistry(out)).toEqual(chemistry(writeMolfile(read(out).doc)));
    expect(chemistry(out).atoms[0]).toBe(`C|0|${withLongV3000Tail.molecules![0].atoms[0].tail}`);
  });
  it('keeps unknown SD blocks', () => { expect(writeMolfile(read(withSdBlock('> <Note>\nhello')).doc)).toContain('> <Note>\nhello'); });

  it('numbers PolymersList and SurfaceChemistry by atom, TextNode by shape ordinal', () => {
    const out = writeMolfile(mixedV2000);
    expect(out).toContain('> <PolymersList>\n0/1/1.00-2.00 5/54/1.00-2.00 12/61/1.43-1.55 13/54/1.00-2.00\n');
    expect(out).toMatch(/^2#\w{6}#t_61_2#/m);
    const sc = JSON.parse(out.split('> <SurfaceChemistry>\n')[1].split('\n')[0]);
    expect(sc.shapes.map((s: { atom: number }) => s.atom)).toEqual([0, 5, 12, 13]);
    expect(sc.bonds.map((b: { bond: number }) => b.bond)).toEqual([0, 4, 5, 11]);
    expect(read(out).warnings).toEqual([]);
  });

  it('rewrites a masked charge column once no M  CHG line is written', () => {
    // m1: N with M  CHG +1. m2: O whose column says -1 (code 5) but is masked by that M  CHG, so its charge is 0.
    const masked = ' 0  5  0  0  0  0  0  0  0  0  0  0';
    const d: Doc = {
      ...twoMolecules,
      molecules: [
        { ...twoMolecules.molecules![1], id: 'm1' },
        { id: 'm2', atoms: [{ id: 'o1', symbol: 'O', x: 2, y: 0, z: 0, charge: 0, src: 2, tail: masked }], bonds: [], props: [] },
      ],
    };
    expect(chemistry(writeMolfile(d)).atoms).toEqual([`N|1|${TAIL}`, `O|0|${masked}`]);
    const out = writeMolfile(reduce(d, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: ['m1'] }));
    expect(out).not.toContain('M  CHG');
    expect(chemistry(out)).toEqual({ atoms: [`O|0|${TAIL}`], bonds: [], props: [] });
  });
  it('keeps atom tails byte-identical in a file without M  CHG', () => {
    // Real-atom lines: three coordinates, then an element symbol (not the R# / A shape placeholders).
    const tails = (text: string) => text.split('\n')
      .filter((l) => /^(\s*-?\d+\.\d{4}){3} /.test(l) && !['R#', 'A'].includes(l.slice(31, 34).trim()))
      .map((l) => l.slice(34));
    const src = fixture('mixed_atoms_v2000.mol')
      .replace('22.6688   -5.5485    0.0000 C   0  0', '22.6688   -5.5485    0.0000 C   0  3')
      .replace('23.1688   -6.4146    0.0000 C   0  0', '23.1688   -6.4146    0.0000 C   0  4');
    const out = writeMolfile(read(src).doc);
    expect(out).not.toContain('M  CHG');
    expect(tails(src)).toHaveLength(10);
    expect(tails(out)).toEqual(tails(src));
    expect(chemistry(out)).toEqual(chemistry(src));
  });
  it('a merge keeps a column-only charge next to an M  CHG charge, in either order', () => {
    const one = (symbol: string, column: number, chg: string) => `
  x

  2  1  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 ${symbol}   0  ${column}  0  0  0  0  0  0  0  0  0  0
   -1.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
${chg}M  END
> <PolymersList>
1/95/1.00-1.00
$$$$
`;
    const n = read(one('N', 0, 'M  CHG  1   1   1\n')).doc; // N+ from M  CHG
    const o = read(one('O', 5, '')).doc; // O- from the charge column only
    const charges = (out: string) => read(out).doc.molecules!.flatMap((m) => m.atoms.map((a) => `${a.symbol}${a.charge}`));
    expect(charges(writeMolfile(mergeDocs(n, o)))).toEqual(['N1', 'O-1']);
    expect(charges(writeMolfile(mergeDocs(o, n)))).toEqual(['O-1', 'N1']);
  });
  it('keeps the V2000 chiral flag (counts line cols 13-15)', () => {
    const src = fixture('mixed_atoms_v2000.mol').replace(' 14 12  0  0  0', ' 14 12  0  0  1');
    const r = read(src);
    expect(r.doc.source).toEqual({ version: 2000, chiral: 1 });
    const out = writeMolfile(r.doc);
    expect(out.split('\n')[3].slice(12, 15)).toBe('  1');
    expect(read(out).doc.source).toEqual({ version: 2000, chiral: 1 });
    expect(writeMolfile(read(fixture('mixed_atoms_v2000.mol')).doc).split('\n')[3].slice(12, 15)).toBe('  0');
  });
  it('keeps the V3000 chiral flag (5th COUNTS field)', () => {
    const src = fixture('mixed_atoms_v3000.mol').replace('M  V30 COUNTS 22 20 0 0 0', 'M  V30 COUNTS 22 20 0 0 1');
    const r = read(src);
    expect(r.doc.source).toEqual({ version: 3000, chiral: 1 });
    const out = writeMolfile(r.doc);
    expect(out).toContain('M  V30 COUNTS 22 20 0 0 1');
    expect(read(out).doc.source).toEqual({ version: 3000, chiral: 1 });
  });
  it('a pure-surface file never carries the chiral flag', () => {
    const src = fixture('sample731.mol');
    const flagged = src.split('\n').map((l) => (/V2000$/.test(l) ? `${l.slice(0, 12)}  1${l.slice(15)}` : l)).join('\n');
    const r = read(flagged);
    expect(r.doc.source).toBeUndefined();
    expect(writeMolfile(r.doc)).toBe(writeMolfile(read(src).doc));
  });
  it('writes every charge as M  CHG when one does not fit the column', () => {
    const d: Doc = { ...twoMolecules, molecules: twoMolecules.molecules!.map((m, i) => ({
      ...m, props: [], atoms: m.atoms.map((a) => ({ ...a, charge: i ? 1 : 4 })) })) };
    const out = writeMolfile(d);
    expect(out).toMatch(/^M  CHG  2   1   4   2   1$/m);
    expect(chemistry(out).atoms).toEqual([`C|4|${TAIL}`, `N|1|${TAIL}`]);
  });
});

// Made-up molfiles in the formats earlier editors stored (tests/fixtures/corpus): Ketcher 1 labels with
// TextNodeMeta, paragraph labels, the first editor's layout block, Indigo V3000. Files with features the editor cannot keep are
// protected: `unsupported` is non-empty and embed hands the original back verbatim (the protection itself is
// covered end to end in e2e/contract.spec.ts). Every other file must be written back losslessly.
describe('stored-format corpus', () => {
  const dir = 'tests/fixtures/corpus';
  const files = readdirSync(dir).filter((f) => f.endsWith('.mol')).sort();
  const shapes = (d: Doc) => d.templates.map((t) => [t.templateId, t.w, t.h]);
  // Label text per shape, in shape order (the order of d.labels itself is not meaningful).
  const labels = (d: Doc) => d.templates.map((t) => d.labels.filter((l) => l.node === t.id).map((l) => l.runs.map((r) => r.text).join('')));

  it('has the 12 files', () => { expect(files).toHaveLength(12); });
  // None of them uses a feature the editor cannot keep, so every file takes the lossless branch below.
  it('protects none of them', () => {
    expect(files.filter((f) => read(readFileSync(`${dir}/${f}`, 'utf8')).unsupported.length > 0)).toEqual([]);
  });
  it.each(files)('%s is protected or round-trips losslessly', (f) => {
    const src = readFileSync(`${dir}/${f}`, 'utf8');
    const first = read(src);
    if (first.unsupported.length > 0) {
      expect(first.unsupported.every((r) => r.length > 0)).toBe(true);
      return;
    }
    const out = writeMolfile(first.doc);
    expect(chemistry(out)).toEqual(chemistry(src));
    const again = read(out);
    expect(again.unsupported).toEqual([]);
    expect(shapes(again.doc)).toEqual(shapes(first.doc));
    expect(labels(again.doc)).toEqual(labels(first.doc));
    expect(writeMolfile(again.doc)).toBe(out);
  });
});

// Files without real atoms must be written exactly as before molecules were supported. The snapshot was
// checked against the pre-feature writer (same deterministic ids, so label keys match too).
describe('pure-surface output', () => {
  const files = [
    ...readdirSync('tests/fixtures').filter((f) => f.endsWith('.mol')).map((f) => `tests/fixtures/${f}`),
    ...readdirSync('tests/fixtures/corpus').filter((f) => f.endsWith('.mol')).map((f) => `tests/fixtures/corpus/${f}`),
  ].sort();
  const pure = files.filter((f) => { const r = read(readFileSync(f, 'utf8')); return !r.doc.molecules && r.unsupported.length === 0; });
  it('covers the pure-surface fixtures', () => { expect(pure.length).toBe(16); });
  it.each(pure)('%s is written as before', (f) => { expect(writeMolfile(read(readFileSync(f, 'utf8')).doc)).toMatchSnapshot(); });
  it('drops the editor-owned TextNodeMeta block', () => {
    const src = readFileSync('tests/fixtures/corpus/k1-a-textnodemeta.mol', 'utf8');
    expect(src).toContain('> <TextNodeMeta>');
    const { doc } = read(src);
    expect(doc.sdExtra).toBeUndefined();
    expect(writeMolfile(doc)).not.toContain('TextNodeMeta');
  });
});
