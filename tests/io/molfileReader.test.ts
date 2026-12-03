import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { readMolfile } from '../../src/io/molfileReader';
import { fromNative, toNative } from '../../src/io/nativeFormat';
import { writeMolfile } from '../../src/io/molfileWriter';
import { parseCatalog } from '../../src/catalog/catalog';
import { BOND_TYPES } from '../../src/model/bondTypes';
import { EMPTY_DOC } from '../../src/model/types';
import type { Doc, TemplateNode } from '../../src/model/types';
import { chemistry } from './chemistry';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const fixture = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');

// Deterministic ids that do not depend on call order: t1, t2 / b1 / l1 ...
const counterIds = () => {
  const n: Record<string, number> = {};
  return (p: string) => `${p}${(n[p] = (n[p] ?? 0) + 1)}`;
};
const read = (text: string) => readMolfile(text, catalog, counterIds());

const withMLine = (text: string, line: string) => text.replace('M  END', `${line}\nM  END`);
const withSymbol = (sym: string) =>
  `\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n`;

describe('readMolfile mixed files', () => {
  it('reads sample 729 as 4 shapes, 2 molecules of 10 C in all, and 4 shape–atom bonds', () => {
    const r = read(fixture('mixed_atoms_v2000.mol'));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates).toHaveLength(4);
    // Shape atom 6 (R#) sits between C2–C5 and C7–C12, so there is no atom–atom path between them: 2 molecules.
    expect(r.doc.molecules).toHaveLength(2);
    const atoms = r.doc.molecules!.flatMap((m) => m.atoms);
    expect(atoms.map((a) => a.symbol)).toEqual(Array(10).fill('C'));
    expect(r.doc.bonds.filter((b) => atoms.some((a) => a.id === b.to.node || a.id === b.from.node))).toHaveLength(4);
    expect(r.doc.source).toEqual({ version: 2000, chiral: 0 });
  });
  it('reads sample 734 (V3000) with 21 C and no unsupported reasons', () => {
    const r = read(fixture('mixed_atoms_v3000.mol'));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.molecules!.flatMap((m) => m.atoms)).toHaveLength(21);
  });
  it.each([
    ['M  STY  1   1 SUP', 'S-group'], // without atoms
    ['M  RGP  1   2   1', 'property M  RGP'], // atom 2 is a C
  ])('protects %s', (line, reason) => { expect(read(withMLine(fixture('mixed_atoms_v2000.mol'), line)).unsupported).toContain(reason); });
  it('protects an atom list symbol L without its list', () => { expect(read(withSymbol('L')).unsupported).toEqual(['atom list']); });
  it('reads M  CHG into props and charge', () => {
    const r = read(withMLine(fixture('mixed_atoms_v2000.mol'), 'M  CHG  1   2  -1'));
    const a = r.doc.molecules![0].atoms.find((x) => x.src === 1)!;
    expect(a.charge).toBe(-1);
    expect(r.doc.molecules![0].props).toEqual([{ kind: 'CHG', atom: a.id, value: -1 }]);
  });
  it('pure-surface sample 731 reads exactly as before', () => {
    expect(read(fixture('sample731.mol')).doc.molecules ?? []).toEqual([]);
  });

  it('keeps sources, tails and the bond split of sample 729', () => {
    const { doc } = read(fixture('mixed_atoms_v2000.mol'));
    expect(doc.templates.map((t) => [t.src, t.templateId])).toEqual([[0, 1], [5, 54], [12, 61], [13, 54]]);
    const [m] = doc.molecules!;
    expect(doc.molecules!.map((x) => x.atoms.map((a) => a.src))).toEqual([[1, 2, 3, 4], [6, 7, 8, 9, 10, 11]]);
    expect(m.atoms[0]).toMatchObject({ x: 22.6688, y: -5.5485, z: 0, charge: 0, tail: ' 0  0  0  0  0  0  0  0  0  0  0  0' });
    // Bonds 0, 4, 5 and 11 touch a shape; the 8 others are atom–atom.
    expect(doc.bonds.map((b) => b.src)).toEqual([0, 4, 5, 11]);
    expect(doc.bonds[0]).toMatchObject({ from: { node: doc.templates[0].id }, to: { node: m.atoms[0].id, anchor: [0, 0] } });
    expect(doc.molecules!.map((x) => x.bonds.map((b) => b.src))).toEqual([[1, 2, 3], [6, 7, 8, 9, 10]]);
    expect(m.bonds[0]).toMatchObject({ a: m.atoms[0].id, b: m.atoms[1].id, code: 1, stereo: 0, tail: '     0  0' });
    expect(doc.sdExtra).toBeUndefined();
  });
  it('reads V3000 tails, CFG and CHG=', () => {
    const text = fixture('mixed_atoms_v3000.mol')
      .replace('M  V30 1 C 9.01205 -5.06485 0.0 0', 'M  V30 1 C 9.01205 -5.06485 0.5 0 CHG=-1 MASS=13')
      .replace('M  V30 1 1 1 2', 'M  V30 1 1 1 2 CFG=1 TOPO=1');
    const r = read(text);
    expect(r.unsupported).toEqual([]);
    const [m] = r.doc.molecules!;
    expect(m.atoms[0]).toMatchObject({ symbol: 'C', z: 0.5, charge: -1, tail: '0 CHG=-1 MASS=13', src: 0 });
    expect(m.atoms[1].tail).toBe('0');
    expect(m.bonds[0]).toMatchObject({ code: 1, stereo: 1, tail: 'TOPO=1', src: 0 });
    expect(m.bonds.find((b) => b.src === 9)!.code).toBe(3);
    expect(r.doc.templates.map((t) => [t.src, t.templateId])).toEqual([[21, 2]]);
    expect(r.doc.source).toEqual({ version: 3000, chiral: 0 });
  });
  it('the charge column is read, and any M  CHG resets it for every atom', () => {
    const col = (text: string, n: number, code: string) => {
      const lines = text.split('\n');
      const i = lines.findIndex((l) => l.includes(' V2000')) + n;
      lines[i] = `${lines[i].slice(0, 36)}${code}${lines[i].slice(39)}`;
      return lines.join('\n');
    };
    const base = col(col(fixture('mixed_atoms_v2000.mol'), 2, '  3'), 3, '  5');
    const atoms = (t: string) => read(t).doc.molecules![0].atoms;
    expect(atoms(base).slice(0, 2).map((a) => a.charge)).toEqual([1, -1]);
    expect(read(base).doc.molecules![0].props).toEqual([]);
    const reset = atoms(withMLine(base, 'M  CHG  1   3   2'));
    expect(reset.slice(0, 2).map((a) => a.charge)).toEqual([0, 2]);
  });
  it('reads M  RAD and M  ISO as props without changing the charge', () => {
    const r = read(withMLine(fixture('mixed_atoms_v2000.mol'), 'M  RAD  1   3   2\nM  ISO  2   2  13   4  13'));
    const [m] = r.doc.molecules!;
    const id = (src: number) => m.atoms.find((a) => a.src === src)!.id;
    expect(m.props).toEqual([
      { kind: 'RAD', atom: id(2), value: 2 }, { kind: 'ISO', atom: id(1), value: 13 }, { kind: 'ISO', atom: id(3), value: 13 },
    ]);
    expect(m.atoms.every((a) => a.charge === 0)).toBe(true);
  });
  it('splits atoms into molecules by connectivity, ordered by first atom', () => {
    // Break bond 9-10 (index 8): the C7–C12 chain splits in two.
    const text = fixture('mixed_atoms_v2000.mol').replace('  9 10  1  0     0  0\n', '').replace(' 14 12  0', ' 14 11  0');
    const ms = read(text).doc.molecules!;
    expect(ms.map((m) => m.atoms.map((a) => a.src))).toEqual([[1, 2, 3, 4], [6, 7, 8], [9, 10, 11]]);
    expect(new Set(ms.map((m) => m.id)).size).toBe(3);
  });
  it.each([
    ['an M  ALS line', withMLine(fixture('mixed_atoms_v2000.mol'), 'M  ALS   2  2 F C   N   '), 'atom list'],
    ['an atom list count', fixture('mixed_atoms_v2000.mol').replace(' 14 12  0', ' 14 12  1'), 'atom list'],
    ['a shape alias on a real atom', withMLine(fixture('mixed_atoms_v2000.mol'), 'A    2\nt_95_0'), 'alias on a chemical atom'],
    ['a bare NOT symbol', withSymbol('NOT'), 'atom NOT'],
    ['a group abbreviation', withMLine(fixture('mixed_atoms_v2000.mol'), 'G    2  3\nMe'), 'group abbreviation'],
    ['an atom value', withMLine(fixture('mixed_atoms_v2000.mol'), 'V    2 note'), 'atom value'],
    ['a reaction', `$RXN\n\n  test\n\n  1  1\n`, 'reaction or R-group file'],
    ['an R-group file', `$MDL  REV  1\n`, 'reaction or R-group file'],
    ['a V3000 S-group without atoms', fixture('mixed_atoms_v3000.mol').replace('M  V30 END CTAB', 'M  V30 BEGIN SGROUP\nM  V30 1 SUP 0 LABEL=Me\nM  V30 END SGROUP\nM  V30 END CTAB'), 'S-group'],
    ['a V3000 COLLECTION', fixture('mixed_atoms_v3000.mol').replace('M  V30 END CTAB', 'M  V30 BEGIN COLLECTION\nM  V30 END COLLECTION\nM  V30 END CTAB'), 'V3000 COLLECTION block'],
    ['a V3000 row between the atom and bond blocks', fixture('mixed_atoms_v3000.mol').replace('M  V30 BEGIN BOND', 'M  V30 STRAY 1\nM  V30 BEGIN BOND'), 'V3000 STRAY row'],
    ['an unknown V3000 block', fixture('mixed_atoms_v3000.mol').replace('M  V30 END CTAB', 'M  V30 BEGIN OBJ3D\nM  V30 END OBJ3D\nM  V30 END CTAB'), 'V3000 OBJ3D block'],
    ['a V3000 R-group list', fixture('mixed_atoms_v3000.mol').replace('M  V30 2 C 9.87807 -5.56486 0.0 0', 'M  V30 2 C 9.87807 -5.56486 0.0 0 RGROUPS=(1 1)'), 'V3000 reference list'],
  ])('protects %s', (_name, text, reason) => { expect(read(text).unsupported).toContain(reason); });
  // Protected before query features were kept (see queryFeatures.test.ts).
  it.each([
    ['an unknown symbol', withSymbol('Xx'), ' Xx '],
    ['a V3000 LINKNODE row', fixture('mixed_atoms_v3000.mol').replace('M  V30 END CTAB', 'M  V30 LINKNODE 1 2 2 1 2 1 3\nM  V30 END CTAB'), 'M  V30 LINKNODE 1 2 2 '],
    ['a V3000 atom reference list', fixture('mixed_atoms_v3000.mol').replace('M  V30 2 C 9.87807 -5.56486 0.0 0', 'M  V30 2 C 9.87807 -5.56486 0.0 0 ATTCHORD=(2 1 1)'), ' ATTCHORD=(2 '],
    ['a V3000 bond reference list', fixture('mixed_atoms_v3000.mol').replace('M  V30 2 1 2 3', 'M  V30 2 1 2 3 ENDPTS=(2 4 5) ATTACH=ANY'), ' ATTACH=ANY ENDPTS=(2 '],
  ])('keeps %s', (_name, text, part) => {
    const r = read(text);
    expect(r.unsupported).toEqual([]);
    expect(writeMolfile(r.doc)).toContain(part);
  });
  it('TextNode indices and aliases are shape ordinals: sample 729 keeps all 4 labels', () => {
    const { doc, warnings } = read(fixture('mixed_atoms_v2000.mol'));
    expect(warnings.filter((w) => /TextNode/.test(w))).toEqual([]);
    expect(doc.labels).toHaveLength(4);
    const on = (atom: number) => doc.labels.find((l) => l.node === doc.templates.find((t) => t.src === atom)!.id)!;
    expect(doc.templates.find((t) => t.src === 5)!.templateId).toBe(54);
    expect(on(5).runs).toEqual([{ text: 'asdfas', bold: true }]);
    expect(on(12).runs).toEqual([{ text: 'asdfas' }]);
    expect(on(13).runs).toEqual([{ text: 'asdfasdf' }]);
  });
  it('a TextNode alias that disagrees with its index wins, with a warning', () => {
    const r = read(fixture('mixed_atoms_v2000.mol').replace('3#t_54_3#', '2#t_54_3#').replace('2#t_61_2#', '3#t_61_2#'));
    expect(r.doc.labels).toHaveLength(4);
    expect(r.warnings).toContain('TextNode 2 has alias t_54_3; using shape 3');
    const shape12 = r.doc.templates.find((t) => t.src === 12)!.id;
    expect(r.doc.labels.find((l) => l.node === shape12)!.runs).toEqual([{ text: 'asdfas' }]);
  });
  it('a PolymersList entry without an atom protects a mixed file', () => {
    const text = fixture('mixed_atoms_v2000.mol').replace('13/54/1.00-2.00', '13/54/1.00-2.00 14/2/1.00-2.00')
      .replace('> </TextNode>', '4#t_2_4#{"paragraphs":[{"parts":[{"text":"orphan"}],"indent":0}],"indent":0}\n> </TextNode>');
    expect(read(text).unsupported).toEqual(['PolymersList that does not match the atoms']);
  });
  it('M  CHG/RAD/ISO on a shape or a missing atom is ignored with a warning', () => {
    const r = read(withMLine(fixture('mixed_atoms_v2000.mol'), 'M  CHG  2   1   1  99  -1\nM  ISO  1   6  13'));
    expect(r.unsupported).toEqual([]);
    expect(r.warnings).toEqual(expect.arrayContaining([
      'M  CHG on atom 1 ignored: not a chemical atom', 'M  CHG on atom 99 ignored: not a chemical atom', 'M  ISO on atom 6 ignored: not a chemical atom',
    ]));
    expect(r.doc.molecules!.flatMap((m) => m.props)).toEqual([]);
  });
  it('src is the file position even after a malformed bond line', () => {
    const text = fixture('mixed_atoms_v2000.mol').replace('  2  3  1  0     0  0', 'garbage');
    const { doc, warnings } = read(text);
    expect(warnings).toContain('Bond 2 is malformed and was skipped');
    expect(doc.molecules!.flatMap((m) => m.bonds.map((b) => b.src))).toEqual([2, 3, 6, 7, 8, 9, 10]);
    expect(doc.bonds.map((b) => b.src)).toEqual([0, 4, 5, 11]);
    const v3 = read(fixture('mixed_atoms_v3000.mol').replace('M  V30 2 1 2 3', 'M  V30 2 1 2 99'));
    expect(v3.doc.molecules!.flatMap((m) => m.bonds).slice(0, 2).map((b) => b.src)).toEqual([0, 2]);
  });
  it('keeps the legacy alias on a shape atom and other symbols readable', () => {
    const legacy = fixture('sample731.mol').replace(/> <PolymersList>\n.*\n/, '').replace('M  END', 'A    1\nt_93_0\nM  END');
    expect(read(legacy).unsupported).toEqual([]);
    for (const sym of ['R#', 'R1', 'A', 'Q', '*', 'Pol', 'D', 'Cl']) expect(read(withSymbol(sym)).unsupported).toEqual([]);
  });
  // C–X–C chain plus an R# shape (atom 4) that has a PolymersList entry; X has none.
  const chainWith = (sym: string) => `
  test

  4  3  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.0000    0.0000    0.0000 ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0
    2.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
  1  4  1  0
M  END
> <PolymersList>
3/95/1.00-1.00
$$$$
`;
  // Protected before query atoms were kept.
  it.each(['A', 'Q', '*', 'R1', 'AH', 'Pol'])('a %s atom with no shape entry, bonded to real atoms, is a locked atom', (sym) => {
    const r = read(chainWith(sym));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates.map((t) => t.src)).toEqual([3]);
    expect(r.doc.molecules!.map((m) => m.atoms.map((a) => a.symbol))).toEqual([['C', sym, 'C']]);
  });
  it('an R# atom with no shape entry, bonded to a real atom, is a locked atom (see lockedR.test.ts)', () => {
    const r = read(chainWith('R#'));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates.map((t) => t.src)).toEqual([3]);
    expect(r.doc.molecules!.map((m) => m.atoms.map((a) => a.symbol))).toEqual([['C', 'R#', 'C']]);
  });
  it('a placeholder atom with a shape entry in a file with real atoms is a shape', () => {
    const r = read(chainWith('C'));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates).toHaveLength(1);
    expect(r.doc.templates[0]).toMatchObject({ templateId: 95, src: 3 });
    const withEntry = read(chainWith('Q').replace('3/95/1.00-1.00', '1/2/1.00-2.00 3/95/1.00-1.00'));
    expect(withEntry.unsupported).toEqual([]);
    expect(withEntry.doc.templates.map((t) => [t.src, t.templateId])).toEqual([[1, 2], [3, 95]]);
  });
  it('a legacy alias or a SurfaceChemistry entry also marks a placeholder as a shape in a file with real atoms', () => {
    const list = '> <PolymersList>\n3/95/1.00-1.00\n';
    const alias = chainWith('C').replace(list, '').replace('M  END', 'A    4\nt_2_0\nM  END');
    expect(read(alias).unsupported).toEqual([]);
    expect(read(alias).doc.templates.map((t) => [t.src, t.templateId])).toEqual([[3, 2]]);
    const sc = JSON.stringify({ v: 2, shapes: [{ atom: 3, template: 2, h: 1, w: 2 }], bonds: [{ bond: 2, from: [0, 0], to: [0, 0] }] });
    const block = chainWith('C').replace(list, () => `> <SurfaceChemistry>\n${sc}\n`);
    expect(read(block).unsupported).toEqual([]);
    expect(read(block).doc.templates.map((t) => [t.src, t.templateId])).toEqual([[3, 2]]);
    // With neither, the same R# is a locked atom, not a shape.
    expect(read(chainWith('C').replace(list, ''))).toMatchObject({ unsupported: [], doc: { templates: [] } });
  });
  it('garbage and empty input give no unsupported reasons', () => {
    for (const bad of ['', 'garbage', 'x\ny\nz\n  9 9 junk V2000\n']) expect(read(bad).unsupported).toEqual([]);
  });
  it('keeps foreign SD blocks verbatim in sdExtra', () => {
    const text = fixture('mixed_atoms_v2000.mol').replace('$$$$', () => '> <CAS>\n50-00-0\n\n>  <NOTE> (1)\nline one\n\n$$$$');
    const { doc } = read(text);
    expect(doc.sdExtra).toEqual(['> <CAS>', '50-00-0', '', '>  <NOTE> (1)', 'line one', '']);
  });
  it('a SurfaceChemistry block lists only the shape atoms and the bonds that touch a shape', () => {
    const shapes = [[0, 1], [5, 54], [12, 61], [13, 54]].map(([atom, template]) => ({ atom, template, h: 1, w: 3 }));
    const bonds = [0, 4, 5, 11].map((bond) => ({ bond, from: [0, 0.5], to: [0.25, 0.25] }));
    const withSc = (j: unknown) => fixture('mixed_atoms_v2000.mol').replace('$$$$', () => `> <SurfaceChemistry>\n${JSON.stringify(j)}\n$$$$`);
    const { doc, warnings } = read(withSc({ v: 2, shapes, bonds }));
    expect(warnings.filter((w) => /SurfaceChemistry/.test(w))).toEqual([]);
    expect(doc.templates.map((t) => t.w)).toEqual([3, 3, 3, 3]);
    expect(doc.bonds[0].from.anchor).toEqual([0, 0.5]);
    expect(doc.bonds[0].to.anchor).toEqual([0, 0]); // atom end: anchor ignored
    for (const bad of [{ v: 2, shapes: [...shapes].reverse(), bonds }, { v: 2, shapes, bonds: [...bonds, { bond: 1, from: [0, 0], to: [0, 0] }] }]) {
      expect(read(withSc(bad)).warnings.some((w) => /SurfaceChemistry/.test(w))).toBe(true);
    }
  });
});

// R-group numbers belong to the placeholder, not to any chemistry: on shape atoms they are dropped, anywhere else they protect.
describe('R-group numbers', () => {
  const REST = '  0'.repeat(12);
  const atomLine = (sym: string, x: number) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${sym.padEnd(3)}${REST}`;
  /** A V2000 chain of `symbols`; each shape has a PolymersList entry unless `list` says otherwise. props go before M  END. */
  const v2 = (symbols: string[], props: string, list = symbols.flatMap((s, i) => (s === 'R#' ? [`${i}/2/1.00-2.00`] : [])).join(' ')) => [
    '', '  test', '', `${String(symbols.length).padStart(3)}${String(symbols.length - 1).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...symbols.map(atomLine),
    ...symbols.slice(1).map((_, i) => `${String(i + 1).padStart(3)}${String(i + 2).padStart(3)}  1  0  0  0  0`),
    ...(props ? [props] : []), 'M  END', ...(list ? ['> <PolymersList>', list] : []), '$$$$', '',
  ].join('\n');
  /** The V3000 twin: `rows` are the ATOM rows after the atom number, `bond` is added to the first bond row. */
  const v3 = (rows: string[], list: string, bond = '') => [
    '', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
    `M  V30 COUNTS ${rows.length} ${rows.length - 1} 0 0 0`, 'M  V30 BEGIN ATOM',
    ...rows.map((r, i) => `M  V30 ${i + 1} ${r}`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
    ...rows.slice(1).map((_, i) => `M  V30 ${i + 1} 1 ${i + 1} ${i + 2}${i === 0 ? bond : ''}`),
    'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ...(list ? ['> <PolymersList>', list] : []), '$$$$', '',
  ].join('\n');

  it('V2000: opens pure-surface and mixed files, warns, and writes no M  RGP', () => {
    for (const [text, atoms, shapes] of [
      [v2(['R#', 'R#'], 'M  RGP  2   1   1   2   2'), [1, 2], 2],
      [v2(['C', 'R#', 'N', 'R#'], 'M  RGP  1   2   1\nM  RGP  1   4   2\nM  CHG  1   3   1'), [2, 4], 2],
    ] as const) {
      const r = read(text);
      expect(r.unsupported).toEqual([]);
      expect(r.warnings).toEqual(atoms.map((n) => `M  RGP on atom ${n} ignored: not a chemical atom`));
      expect(r.doc.templates.map((t) => [t.templateId, t.h, t.w])).toEqual(Array(shapes).fill([2, 1, 2]));
      const out = writeMolfile(r.doc);
      expect(out).not.toContain('RGP');
      expect(read(out)).toMatchObject({ unsupported: [], warnings: [] });
    }
    expect(read(v2(['C', 'R#', 'N'], 'M  RGP  1   2   1\nM  CHG  1   3   1')).doc.molecules!.map((m) => m.atoms.map((a) => `${a.symbol}${a.charge}`)))
      .toEqual([['C0'], ['N1']]);
  });
  it('V2000: the numbers are checked against the atoms, for every placeholder symbol', () => {
    for (const sym of ['R#', 'R1', 'A', '*']) expect(read(v2([sym, 'R#'], 'M  RGP  1   1  12')).unsupported).toEqual([]);
  });
  it.each([
    ['a real atom', 'M  RGP  1   1   1'],
    ['a shape and a real atom', 'M  RGP  2   2   1   1   1'],
    ['a missing atom', 'M  RGP  1   9   1'],
    ['atom 0', 'M  RGP  1   0   1'],
    ['a zero count', 'M  RGP  0'],
    ['a zero count with a pair', 'M  RGP  0   2   1'],
    ['a negative count', 'M  RGP -1   2   1'],
    ['a bad count', 'M  RGP  x   2   1'],
    ['a count that only starts with a digit', 'M  RGP  1x   2   1'],
    ['no values at all', 'M  RGP'],
    ['a missing value', 'M  RGP  1   2'],
    ['an atom that is not a number', 'M  RGP  1   y   1'],
    ['a value that is not a number', 'M  RGP  1   2   y'],
    ['fewer pairs than declared', 'M  RGP  2   2   1'],
    ['more pairs than declared', 'M  RGP  1   2   1   1   1'],
    ['one good line and one bad line', 'M  RGP  1   2   1\nM  RGP  1   1   1'],
  ])('V2000: protects M  RGP with %s', (_name, line) => {
    expect(read(v2(['C', 'R#', 'N'], line)).unsupported).toEqual(['property M  RGP']);
  });
  it('V2000: a malformed M  RGP protects a pure-surface file too', () => {
    expect(read(v2(['R#', 'R#'], 'M  RGP  3   1   1')).unsupported).toEqual(['property M  RGP']);
  });

  it('V3000: opens pure-surface and mixed files, warns, and writes no RGROUPS', () => {
    for (const [text, shapes] of [
      [v3(['R# 0 0 0 0 RGROUPS=(1 1)', 'R# 1 0 0 0 RGROUPS=(2 1 2)'], '0/2/1.00-2.00 1/2/1.00-2.00'), 2],
      [v3(['R# 0 0 0 0 RGROUPS=( 1  1 ) MASS=1', 'C 1 0 0 0 CHG=-1'], '0/2/1.00-2.00'), 1],
    ] as const) {
      const r = read(text);
      expect(r.unsupported).toEqual([]);
      expect(r.warnings[0]).toBe('RGROUPS on atom 1 ignored: not a chemical atom');
      expect(r.warnings).toHaveLength(shapes);
      expect(r.doc.templates.map((t) => [t.templateId, t.h, t.w])).toEqual(Array(shapes).fill([2, 1, 2]));
      const out = writeMolfile(r.doc);
      expect(out).not.toMatch(/RGROUPS|\(/);
      expect(read(out)).toMatchObject({ unsupported: [], warnings: [] });
      if (shapes === 1) expect(read(out).doc.molecules![0].atoms[0]).toMatchObject({ symbol: 'C', charge: -1, tail: '0 CHG=-1' });
    }
  });
  it('V3000: a list split over a continuation line is read', () => {
    expect(read(v3(['R# 0 0 0 0 RGROUPS=(1 -\nM  V30 1)', 'C 1 0 0 0'], '0/2/1.00-2.00')).unsupported).toEqual([]);
  });
  it.each([
    ['another list on the same row', 'R# 1 0 0 0 RGROUPS=(1 1) ATTCHORD=(2 1 1)', ''],
    ['another list before it', 'R# 1 0 0 0 ATTCHORD=(2 1 1) RGROUPS=(1 1)', ''],
    ['a second RGROUPS', 'R# 1 0 0 0 RGROUPS=(1 1) RGROUPS=(1 2)', ''],
    ['another list alone', 'R# 1 0 0 0 ATTCHORD=(2 1 1)', ''],
    ['an unclosed list', 'R# 1 0 0 0 RGROUPS=(1 1', ''],
    ['an unclosed list before another one', 'R# 1 0 0 0 RGROUPS=(1 1 ATTCHORD=(2 1 1)', ''],
    ['text glued to the list', 'R# 1 0 0 0 RGROUPS=(1 1)MASS=2', ''],
    ['a key that only ends in RGROUPS', 'R# 1 0 0 0 XRGROUPS=(1 1)', ''],
    ['an empty list', 'R# 1 0 0 0 RGROUPS=()', ''],
    ['a zero count', 'R# 1 0 0 0 RGROUPS=(0)', ''],
    ['a wrong count', 'R# 1 0 0 0 RGROUPS=(2 1)', ''],
    ['a value that is not a number', 'R# 1 0 0 0 RGROUPS=(1 x)', ''],
    ['a list on a bond', 'R# 1 0 0 0', ' ENDPTS=(2 1 2)'],
    ['RGROUPS on a bond', 'R# 1 0 0 0', ' RGROUPS=(1 1)'],
  ])('V3000: protects %s', (_name, shape, bond) => {
    expect(read(v3(['C 0 0 0 0', shape, 'N 2 0 0 0'], '1/2/1.00-2.00', bond)).unsupported).toEqual(['V3000 reference list']);
  });
  it('V3000: protects RGROUPS on a real atom', () => {
    expect(read(v3(['C 0 0 0 0 RGROUPS=(1 1)', 'R# 1 0 0 0'], '1/2/1.00-2.00')).unsupported).toEqual(['V3000 reference list']);
  });

  // Protected before R-group numbers were kept on locked R# atoms (see queryFeatures.test.ts).
  it('a numbered placeholder with no shape entry in a file with real atoms is a locked atom', () => {
    expect(read(v2(['C', 'R#'], 'M  RGP  1   2   1', '')).unsupported).toEqual([]);
    expect(read(v3(['C 0 0 0 0', 'R# 1 0 0 0 RGROUPS=(1 1)'], '')).unsupported).toEqual([]);
  });
  it('$RGP files and V3000 RGROUP blocks stay protected', () => {
    expect(read('$RGP\n  1\n').unsupported).toEqual(['reaction or R-group file']);
    const block = v3(['R# 0 0 0 0 RGROUPS=(1 1)', 'C 1 0 0 0'], '0/2/1.00-2.00')
      .replace('M  END', 'M  V30 BEGIN RGROUP 1\nM  V30 RLOGIC 0 0 ""\nM  V30 END RGROUP\nM  END');
    expect(read(block).unsupported).toEqual(['V3000 RGROUP block']);
  });
});

// Older files have PolymersList between the bonds and M  END, so the list ends at the next property line or M  END.
describe('PolymersList before M  END', () => {
  const LIST = '> <PolymersList>\n2/2/1.00-2.00';
  const file = (props: string, end = 'M  END\n$$$$\n') => `
  legacy

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.0000    0.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
   -1.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  1  3  1  0
${props}
${end}`;
  it.each([
    ['M  RGP before the list', `M  RGP  1   3   1\nM  CHG  1   2   1\n${LIST}`],
    ['M  RGP after the list', `${LIST}\nM  RGP  1   3   1\nM  CHG  1   2   1`],
    ['M  RGP on both sides of the list', `M  CHG  1   2   1\n${LIST}\nM  RGP  1   3   1`],
  ])('opens, writes and re-reads with the same shape and chemistry: %s', (_name, props) => {
    const src = file(props);
    const first = read(src);
    expect(first.unsupported).toEqual([]);
    expect(first.warnings).toEqual(['M  RGP on atom 3 ignored: not a chemical atom']);
    expect(first.doc.templates.map((t) => [t.templateId, t.h, t.w, t.x, t.y])).toEqual([[2, 1, 2, -1, 0]]);
    expect(first.doc.molecules!.flatMap((m) => m.atoms.map((a) => `${a.symbol}${a.charge}`))).toEqual(['C0', 'N1']);
    const out = writeMolfile(first.doc);
    expect(out).not.toContain('RGP');
    const again = read(out);
    expect(again).toMatchObject({ unsupported: [], warnings: [] });
    expect(again.doc.templates.map((t) => [t.templateId, t.h, t.w, t.x, t.y])).toEqual([[2, 1, 2, -1, 0]]);
    expect(chemistry(out)).toEqual(chemistry(src));
    expect(chemistry(out).props).toEqual(['CHG|N|1']);
  });
  it('a pure-surface file gets no extra shapes', () => {
    const r = read('\n  t\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0\n'
      + 'M  RGP  1   1   1\n> <PolymersList>\n0/2/1.00-2.00\nM  END\n$$$$\n');
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates.map((t) => [t.templateId, t.h, t.w])).toEqual([[2, 1, 2]]);
  });
  it.each([
    ['M  STY  1   1 SUP', 'S-group'], // without atoms
    ['M  RGP  1   1   1', 'property M  RGP'],
    ['M  ALS   2  2 F C   N   ', 'atom list'],
    ['A    1\nt_95_0', 'alias on a chemical atom'],
    ['G    1  2\nMe', 'group abbreviation'],
    ['V    1 note', 'atom value'],
  ])('still protects "%s" after the list', (line, reason) => {
    const r = read(file(`${LIST}\n${line}`));
    expect(r.unsupported).toEqual([reason]);
    expect(r.doc.templates).toHaveLength(1);
  });
  it('keeps an ordinary alias on a real atom after the list', () => {
    const r = read(file(`${LIST}\nA    1\nMe`));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.molecules![0].atoms[0].alias).toBe('Me');
  });
  it('without M  END an SD block still ends the properties (and the file is protected)', () => {
    expect(read(file('> <NOTE>\nV  is not an atom value', '$$$$\n').replace('> <NOTE>', `${LIST}\n> <NOTE>`)).unsupported).toEqual(['no M  END']);
  });
});

describe('readMolfile', () => {
  it('reads sample731', () => {
    const { doc } = read(fixture('sample731.mol'));
    expect(doc.templates.map((t) => t.templateId)).toEqual([93, 2]);
    expect(doc.templates[0]).toMatchObject({ x: 18.975, y: -7.3, w: 3, h: 1 });
    expect(doc.bonds).toHaveLength(1);
    expect(doc.bonds[0]).toMatchObject({ type: 'single', from: { node: 't1', anchor: [0, 0] }, to: { node: 't2', anchor: [0, 0] } });
    const byNode = Object.fromEntries(doc.labels.map((l) => [l.node, l]));
    expect(byNode.t1.runs).toEqual([{ text: 'A-2o4' }]);
    expect(byNode.t2.runs).toEqual([{ text: '10% PtPd' }]);
    expect(byNode.t1.offset).toEqual([1.75, 0]); // default: w/2 + 0.25 with w = 3
  });

  it('reads CRLF input', () => {
    const lf = read(fixture('sample731.mol'));
    const crlf = read(fixture('sample731.crlf.mol'));
    expect(fixture('sample731.crlf.mol')).toContain('\r\n');
    expect(crlf).toEqual(lf);
    expect(read(fixture('sample731.mol').replace(/\n/g, '\r')).doc).toEqual(lf.doc);
  });

  it('reads polymer_multi_template', () => {
    const { doc, warnings } = read(fixture('polymer_multi_template.mol'));
    expect(doc.templates.map((t) => t.templateId)).toEqual([52, 52, 52, 24, 53, 35]);
    expect(doc.templates[3]).toMatchObject({ w: 1, h: 1 });
    expect(doc.templates[5]).toMatchObject({ w: 2, h: 2 });
    expect(doc.templates[0]).toMatchObject({ x: 2.025, y: -2.025, w: 2, h: 1.5 });
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('reads polymer_single_template', () => {
    const { doc } = read(fixture('polymer_single_template.mol'));
    expect(doc.templates.map((t) => t.templateId)).toEqual([52]);
  });

  it('reads polymer_broken_legacy without throwing', () => {
    const r = read(fixture('polymer_broken_legacy.mol'));
    expect(r.doc.templates.map((t) => t.templateId)).toEqual([52, 52, 52, 24, 53, 35]);
  });

  it('garbage input yields empty doc with warning', () => {
    for (const bad of ['', '   \n ', 'hello world', '\u0000\u0001garbage\n\n\n', '{"a":1}', 'x\ny\nz\n  9 9 junk V2000\n']) {
      const r = read(bad);
      expect(r.doc).toEqual(EMPTY_DOC);
      expect(r.warnings.length).toBeGreaterThan(0);
    }
    // truncated CTAB must not throw
    expect(() => read('\n\n\n  5  5  0  0  0  0  0  0  0  0999 V2000\n 1.0 2.0 0.0 R#\n')).not.toThrow();
  });

  it('unknown template becomes 1x1 node with warning', () => {
    const text = fixture('sample731.mol').replace('0/93/1.00-3.00', '0/999');
    const { doc, warnings } = read(text);
    expect(doc.templates[0]).toMatchObject({ templateId: 999, w: 1, h: 1 });
    expect(warnings.join()).toContain('999');
  });

  it('legacy 0 / 0s map to bead 95 / surface 96', () => {
    const text = fixture('sample731.mol').replace('0/93/1.00-3.00 1/2/1.00-2.00', '0 0s');
    const { doc } = read(text);
    expect(doc.templates.map((t) => t.templateId)).toEqual([95, 96]);
    expect(doc.templates[1]).toMatchObject({ w: catalog.byId.get(96)!.w, h: catalog.byId.get(96)!.h });
  });

  it('legacy A n / t_x_y aliases give templates', () => {
    const text = fixture('sample731.mol').replace(/> <PolymersList>\n.*\n/, '')
      .replace('M  END', 'A    1\nt_93_0\nA    2\nt_2_1\nM  END');
    expect(read(text).doc.templates.map((t) => t.templateId)).toEqual([93, 2]);
  });

  it('reads 4-field TextNode with # in content and keeps key', () => {
    const text = fixture('sample731.mol').replace(/> <TextNode>[\s\S]*> <\/TextNode>/,
      '> <TextNode>\n0#abc123#t_93_0#{"blocks":[{"key":"abc123","text":"Pt#2 µ","type":"unstyled","depth":0,"inlineStyleRanges":[],"entityRanges":[],"data":{}}],"entityMap":{}}\n> </TextNode>');
    const { doc } = read(text);
    expect(doc.labels).toHaveLength(1);
    expect(doc.labels[0]).toMatchObject({ node: 't1', key: 'abc123', runs: [{ text: 'Pt#2 µ' }] });
  });

  it('applies SurfaceEditorLayout', () => {
    const text = fixture('sample731.mol').replace('$$$$',
      '> <SurfaceEditorLayout>\n{"v":1,"bonds":[[0,[0,0.5],[0,-0.5]]],"labels":[[0,[1.9,0]],[1,[1.4,0]]]}\n$$$$');
    const { doc } = read(text);
    expect(doc.bonds[0].from.anchor).toEqual([0, 0.5]);
    expect(doc.bonds[0].to.anchor).toEqual([0, -0.5]);
    expect(doc.labels.find((l) => l.node === 't1')!.offset).toEqual([1.9, 0]);
    expect(doc.labels.find((l) => l.node === 't2')!.offset).toEqual([1.4, 0]);
  });

  it('SurfaceChemistry block gives sizes, labels (plain and rich), keys, offsets and anchors', () => {
    const block = {
      v: 2,
      shapes: [
        { atom: 0, template: 93, h: 1.5, w: 4, label: { text: 'A-203', runs: [{ t: 'A-20' }, { t: '3', sub: true }], key: 'ym6gft', dx: 2.25, dy: 0.5 } },
        { atom: 1, template: 2, h: 1, w: 2, label: { text: '10% PtPd', dx: 1.25, dy: 0 } },
      ],
      bonds: [{ bond: 0, type: 'single', from: [0, 0.5], to: [0, -0.5] }],
    };
    const text = fixture('sample731.mol').replace('$$$$', `> <SurfaceChemistry>\n${JSON.stringify(block)}\n$$$$`);
    const { doc, warnings } = read(text);
    expect(warnings).toEqual([]);
    expect(doc.templates.map((t) => [t.templateId, t.h, t.w])).toEqual([[93, 1.5, 4], [2, 1, 2]]);
    expect(doc.bonds[0]).toMatchObject({ type: 'single', from: { anchor: [0, 0.5] }, to: { anchor: [0, -0.5] } });
    const byNode = Object.fromEntries(doc.labels.map((l) => [l.node, l]));
    expect(byNode.t1).toMatchObject({ key: 'ym6gft', offset: [2.25, 0.5], runs: [{ text: 'A-20' }, { text: '3', sub: true }] });
    expect(byNode.t2).toMatchObject({ offset: [1.25, 0], runs: [{ text: '10% PtPd' }] });
  });

  it('a SurfaceChemistry block that does not fit the CTAB is ignored with a warning (legacy blocks used)', () => {
    for (const bad of ['not json', '{"v":2,"shapes":[{"atom":0,"template":93,"h":1,"w":3}],"bonds":[]}', '{"v":3,"shapes":[],"bonds":[]}']) {
      const { doc, warnings } = read(fixture('sample731.mol').replace('$$$$', `> <SurfaceChemistry>\n${bad}\n$$$$`));
      expect(doc.templates.map((t) => t.templateId)).toEqual([93, 2]);
      expect(doc.labels).toHaveLength(2);
      expect(warnings.some((w) => /SurfaceChemistry/.test(w))).toBe(true);
    }
  });

  it('old files with SurfaceEditorLayout (v1) still read', () => {
    const { doc, warnings } = read(fixture('layout_v1.mol'));
    expect(warnings).toEqual([]);
    expect(doc.bonds[0].from.anchor).toEqual([0, 0.5]);
    expect(doc.labels.map((l) => l.offset)).toEqual([[1.9, 0], [1.4, 0]]);
  });

  it('layout with wrong shape keeps the drawing', () => {
    for (const layout of ['{"bonds":5}', '{"labels":5}', '[1,2]', '{"bonds":[5,[0,"x",null],[0,[1,"a"],[0,0]]],"labels":[7,[0,[null,1]],["a",[1,1]]]}']) {
      const r = read(fixture('sample731.mol').replace('$$$$', `> <SurfaceEditorLayout>\n${layout}\n$$$$`));
      expect(r.doc.templates).toHaveLength(2);
      expect(r.doc.bonds).toHaveLength(1);
      expect(r.doc.labels).toHaveLength(2);
      expect(r.doc.bonds[0].from.anchor).toEqual([0, 0]);
      expect(r.doc.labels.find((l) => l.node === 't1')!.offset).toEqual([1.75, 0]);
      if (!layout.startsWith('{"bonds":[')) expect(r.warnings.length).toBeGreaterThan(0);
    }
  });

  it('reads with the default id generator when crypto.randomUUID is unavailable', () => {
    vi.stubGlobal('crypto', {});
    try {
      const { doc } = readMolfile(fixture('sample731.mol'), catalog);
      expect(doc.templates).toHaveLength(2);
      expect(new Set(doc.templates.map((t) => t.id)).size).toBe(2);
    } finally { vi.unstubAllGlobals(); }
  });

  it('bad layout JSON is ignored with a warning', () => {
    const text = fixture('sample731.mol').replace('$$$$', '> <SurfaceEditorLayout>\n{not json\n$$$$');
    const r = read(text);
    expect(r.doc.templates).toHaveLength(2);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});

const node = (n: number, templateId: number, x: number, y: number): TemplateNode => {
  const s = catalog.byId.get(templateId)!;
  return { id: `t${n}`, templateId, x, y, w: s.w, h: s.h };
};
function roundTripDoc(types: typeof BOND_TYPES): Doc {
  const templates = [node(1, 93, 18.975, -7.3), node(2, 2, 19.525, -3.4), node(3, 95, 0, 0), node(4, 96, -4.5, 2.25)];
  return {
    templates,
    bonds: types.map((b, i) => ({
      id: `b${i + 1}`, type: b.type,
      from: { node: `t${(i % 4) + 1}`, anchor: [0.5 * (i % 3), -0.25] as [number, number] },
      to: { node: `t${((i + 1) % 4) + 1}`, anchor: [-0.5, 0.125 * i] as [number, number] },
    })),
    labels: [
      { id: 'l1', node: 't1', offset: [1.9, 0.5], runs: [{ text: 'Al' }, { text: '2', sub: true }, { text: 'O' }, { text: '3', sub: true }], key: 'k3f9a1' },
      { id: 'l2', node: 't2', offset: [1.4, -0.75], runs: [{ text: 'Pt#2 µ', bold: true }, { text: 'x', sup: true }, { text: ' z', italic: true, underline: true }], key: 'p7c2d0' },
    ],
  };
}

describe('round trip', () => {
  it('write→read round-trip deep-equals for a doc using all 14 bond types, sub/sup labels, anchors and offsets', () => {
    const doc = roundTripDoc(BOND_TYPES);
    const text = writeMolfile(doc);
    expect(text).toContain('V3000');
    const r = read(text);
    expect(r.warnings).toEqual([]);
    expect(r.doc).toEqual(doc);
  });

  it('V2000 write→read round-trip', () => {
    const doc = roundTripDoc(BOND_TYPES.filter((b) => !b.needsV3000));
    const text = writeMolfile(doc);
    expect(text).toContain('V2000');
    expect(read(text).doc).toEqual(doc);
  });

  it('fromNative(toNative(doc)) deep-equals doc', () => {
    const doc = roundTripDoc(BOND_TYPES);
    const native = toNative(doc);
    expect(native).toMatchObject({ format: 'surface-chemistry-editor', version: 2 });
    expect(fromNative(JSON.parse(JSON.stringify(native)))).toEqual(doc);
  });

  it('fromNative rejects other formats', () => {
    expect(() => fromNative({ format: 'x', version: 1 })).toThrow('Unsupported format');
    expect(() => fromNative({ format: 'surface-chemistry-editor', version: 2 })).toThrow('Unsupported format');
    expect(() => fromNative({ format: 'surface-chemistry-editor', version: 3, templates: [], bonds: [], labels: [] })).toThrow('Unsupported format');
    expect(() => fromNative(null)).toThrow('Unsupported format');
  });
});

describe('readMolfile bond codes', () => {
  const v2000With = (bondLine: string) =>
    `\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0\n${bondLine}\nM  END\n`;
  const v3000With = (type: number) =>
    `\n  test\n\n  0  0  0     0  0            999 V3000\nM  V30 BEGIN CTAB\nM  V30 COUNTS 2 1 0 0 0\nM  V30 BEGIN ATOM\nM  V30 1 R# 0 0 0 0\nM  V30 2 R# 1 0 0 0\nM  V30 END ATOM\nM  V30 BEGIN BOND\nM  V30 1 ${type} 1 2\nM  V30 END BOND\nM  V30 END CTAB\nM  END\n`;

  it('reads a V2000 dative bond and warns on an unknown code', () => {
    expect(read(v2000With('  1  2  9  0')).doc.bonds[0].type).toBe('dative');
    const r = read(v2000With('  1  2 42  0'));
    expect(r.doc.bonds[0].type).toBe('single');
    expect(r.warnings).toContain('Bond 1 has unknown type 42/0; read as single');
  });
  it('warns on an unknown V3000 code', () => {
    const r = read(v3000With(42));
    expect(r.doc.bonds[0].type).toBe('single');
    expect(r.warnings).toContain('Bond 1 has unknown type 42/0; read as single');
  });
});
