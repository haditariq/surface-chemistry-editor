import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { readMolfile } from '../../src/io/molfileReader';
import { writeMolfile } from '../../src/io/molfileWriter';
import { fromNative, toNative } from '../../src/io/nativeFormat';
import { exportSvg } from '../../src/io/svgExport';
import { mergeDocs } from '../../src/model/merge';
import { reduce } from '../../src/model/reducer';
import type { Doc } from '../../src/model/types';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const read = (text: string) => readMolfile(text, catalog);
const pad = (n: number) => String(n).padStart(3);
const REST = ' 0' + '  0'.repeat(11);

/**
 * Two interleaved molecules, F–X–C and N–O, where X is the symbol under test, so the writer has to renumber their
 * atoms: file order F N X O C (V3000 ids 10 to 50), written order F X C N O.
 */
const BONDS = [[1, 3], [3, 5], [2, 4]];
const v2 = (props: string[] = [], symbol = 'S', { shape = false } = {}) => [
  '', '  test', '', `${pad(shape ? 6 : 5)}${pad(shape ? 4 : 3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...['F', 'N', symbol, 'O', 'C'].map((s, i) => `${i.toFixed(4).padStart(10)}    0.0000    0.0000 ${s.padEnd(3)}${REST}`),
  ...(shape ? [`    9.0000    1.0000    0.0000 R# ${REST}`] : []),
  ...[...BONDS, ...(shape ? [[6, 3]] : [])].map(([a, b]) => `${pad(a)}${pad(b)}  1  0  0  0  0`),
  ...props, 'M  END', ...(shape ? ['> <PolymersList>', '5/95/1.00-1.00'] : []), '$$$$', '',
].join('\n');
const v3 = ({ symbol = 'S', atom = '', bond = '', rows = [] as string[], shape = false } = {}) => [
  '', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${shape ? 6 : 5} ${shape ? 4 : 3} 0 0 0`, 'M  V30 BEGIN ATOM',
  ...['F', 'N', symbol, 'O', 'C'].map((s, i) => `M  V30 ${10 * (i + 1)} ${s} ${i} 0 0 0${i === 2 ? atom : ''}`), ...(shape ? ['M  V30 60 R# 9 1 0 0'] : []),
  'M  V30 END ATOM', 'M  V30 BEGIN BOND',
  ...[...BONDS, ...(shape ? [[6, 3]] : [])].map(([a, b], i) => `M  V30 ${i + 1} 1 ${10 * a} ${10 * b}${i === 0 ? bond : ''}`),
  'M  V30 END BOND', ...rows.map((r) => `M  V30 ${r}`), 'M  V30 END CTAB', 'M  END',
  ...(shape ? ['> <PolymersList>', '5/95/1.00-1.00'] : []), '$$$$', '',
].join('\n');

const open = (text: string): Doc => {
  const r = read(text);
  expect([r.unsupported, r.warnings]).toEqual([[], []]);
  return r.doc;
};
const save = (text: string): string[] => {
  const doc = open(text);
  const once = writeMolfile(doc);
  expect(writeMolfile(open(once))).toBe(once);
  expect(fromNative(JSON.parse(JSON.stringify(toNative(doc))))).toEqual(doc);
  return once.split('\n');
};
const propsOf = (lines: string[]) => lines.slice(4 + Number(lines[3].slice(0, 3)) + Number(lines[3].slice(3, 6)), lines.indexOf('M  END'));
const symbolsOf = (doc: Doc) => (doc.molecules ?? []).map((m) => m.atoms.map((a) => a.symbol).join(' '));
const idOf = (doc: Doc, symbol: string) => doc.molecules!.flatMap((m) => m.atoms).find((a) => a.symbol === symbol)!.id;
const without = (doc: Doc, symbol: string) => reduce(doc, {
  type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: [doc.molecules!.find((m) => m.atoms.some((a) => a.symbol === symbol))!.id],
});

describe('query and pseudo atoms are kept as locked atoms', () => {
  it.each(['A', 'AH', 'Q', 'QH', '*', 'X', 'XH', 'M', 'MH', 'G', 'GH*', 'H+', 'CYC', 'R', 'R1', 'Pol', 'Mod', 'Xx'])('%s', (symbol) => {
    expect(symbolsOf(open(v2([], symbol)))).toEqual([`F ${symbol} C`, 'N O']);
    expect(save(v2([], symbol))[5]).toBe(`    2.0000    0.0000    0.0000 ${symbol.padEnd(3)}${REST}`);
    expect(save(v3({ symbol }))).toContain(`M  V30 2 ${symbol} 2.0000 0.0000 0.0000 0`);
  });

  it('a long V3000 symbol', () => {
    expect(save(v3({ symbol: 'Resin' }))).toContain('M  V30 2 Resin 2.0000 0.0000 0.0000 0');
  });

  it('a placeholder symbol with an ordinary alias, which is how Ketcher saves long names', () => {
    expect(propsOf(save(v2(['A    3', "'Resin'"], 'A')))).toEqual(['A    2', "'Resin'"]);
  });

  it('are drawn with their symbol and no hydrogens', () => {
    expect(exportSvg(open(v2([], 'Q')), new Map())).toMatch(/>Q</);
    expect(exportSvg(open(v2([], 'X')), new Map())).toMatch(/>X</);
  });

  it('can be bonded to a shape, and stay atoms', () => {
    const doc = open(v2([], 'Q', { shape: true }));
    expect([doc.templates.length, doc.bonds.length]).toEqual([1, 1]);
    expect(doc.bonds[0].to.node).toBe(idOf(doc, 'Q'));
    expect(symbolsOf(open(writeMolfile(doc)))).toEqual(['F Q C', 'N O']);
    const drawn = reduce({ ...doc, templates: [...doc.templates, { id: 't', templateId: 95, x: 0, y: 3, w: 1, h: 1 }] },
      { type: 'connect', id: 'b', from: { node: 't', anchor: [0, 0] }, to: { node: idOf(doc, 'Q'), anchor: [0, 0] }, bondType: 'single' });
    expect(drawn.bonds).toHaveLength(2);
    expect(symbolsOf(open(writeMolfile(drawn)))).toEqual(['F Q C', 'N O']);
  });

  it('make a molecule together with another one that has no element', () => {
    expect(symbolsOf(open(v2([], 'X').replace(/ [FC]  ( 0)/g, ' A  $1')))).toEqual(['A X A', 'N O']);
  });

  it.each([['"a b"'], ['NOT'], ['[C,'], ['(R1)']])('a V3000 symbol %s is still refused', (symbol) => {
    expect(read(v3({ symbol })).unsupported).not.toEqual([]);
  });

  it('a shape alias or an unusable list still protects the file', () => {
    expect(read(v2(['A    3', 't_95'], 'A')).unsupported).toContain('atom A');
    expect(read(v2([], 'A').replace('$$$$', '> <PolymersList>\n2/95/1.00-1.00 1/95/1.00-1.00\n$$$$')).unsupported)
      .toContain('PolymersList that does not match the atoms');
  });

  it('a placeholder that is not connected to another atom still protects the file', () => {
    expect(read(v2([], 'Q').replace('  1  3  1  0', '  2  4  1  0').replace('  3  5  1  0', '  2  4  1  0')).unsupported).toEqual(['atom Q']);
  });

  it('the native format rejects a molecule of placeholders, which a molfile would turn into shapes', () => {
    const native = toNative(open(v2([], 'Q')));
    const m = native.molecules![0];
    expect(() => fromNative({ ...native, molecules: [{ ...m, atoms: [m.atoms[1]], bonds: [], props: [] }] })).toThrow('Unsupported format');
  });
});

describe('atom lists', () => {
  it('follow their atom in V2000', () => {
    expect(propsOf(save(v2(['M  ALS   3  3 T Mn  Fe  Co'], 'L')))).toEqual(['M  ALS   2  3 T Mn  Fe  Co  ']);
    expect(propsOf(save(v2(['M  ALS   3  2 F C   N   '], 'L')))).toEqual(['M  ALS   2  2 F C   N   ']);
  });

  it.each(['[V,Mn,Co]', 'NOT[F,Cl]'])('are kept as the V3000 symbol %s', (symbol) => {
    expect(save(v3({ symbol }))).toContain(`M  V30 2 ${symbol} 2.0000 0.0000 0.0000 0`);
  });

  it('are drawn as in Indigo', () => {
    expect(exportSvg(open(v2(['M  ALS   3  3 T Mn  Fe  Co'], 'L')), new Map())).toContain('>[!Mn!Fe!Co]<');
    expect(exportSvg(open(v2(['M  ALS   3  2 F C   N'], 'L')), new Map())).toContain('>[#6,#7]<');
    expect(exportSvg(open(v3({ symbol: 'NOT[F,Cl]' })), new Map())).toContain('>[!F!Cl]<');
  });

  it('draws a symbol that looks like markup as text', () => {
    const svg = exportSvg(open(v3({ symbol: '<img/onerror=x>' })), new Map());
    expect(svg).toContain('&lt;img/onerror=x&gt;');
    expect(svg).not.toContain('<img');
  });

  it.each([
    ['without a list', [], 'L'],
    ['on an atom that is not L', ['M  ALS   3  2 F C   N   '], 'S'],
    ['twice on an atom', ['M  ALS   3  1 F C   ', 'M  ALS   3  1 F N   '], 'L'],
    ['with a wrong count', ['M  ALS   3  3 F C   N   '], 'L'],
    ['with neither T nor F', ['M  ALS   3  2 X C   N   '], 'L'],
    ['on a missing atom', ['M  ALS   3  1 F C   ', 'M  ALS   9  1 F C   '], 'L'],
  ])('%s still protect the file', (_name, props, symbol) => {
    expect(read(v2(props, symbol)).unsupported).toEqual(['atom list']);
  });

  it('are counted in the counts line, as Ketcher writes them', () => {
    const text = v2(['M  ALS   3  2 F C   N   ', 'M  ALS   5  1 T O   '], 'L').replace('  5  3  0', '  5  3  2').replace(' C   0', ' L   0');
    const lines = save(text);
    expect(lines[3].slice(0, 9)).toBe('  5  3  2');
    expect(propsOf(lines)).toEqual(['M  ALS   2  2 F C   N   ', 'M  ALS   3  1 T O   ']);
    expect(save(v2())[3].slice(0, 9)).toBe('  5  3  0');
  });

  it('with another count in the counts line still protect the file', () => {
    expect(read(v2(['M  ALS   3  2 F C   N   '], 'L').replace('  5  3  0', '  5  3  2')).unsupported).toEqual(['atom list']);
  });

  it('in the old list block still protect the file', () => {
    expect(read(v2().replace('  5  3  0', '  5  3  1')).unsupported).toContain('atom list');
  });
});

describe('query properties, attachment points and R-group numbers', () => {
  it.each(['RBC', 'SUB', 'UNS', 'APO'])('M  %s follows its atom', (tag) => {
    expect(propsOf(save(v2([`M  ${tag}  2   3  -2   4   1`])))).toEqual([`M  ${tag}  2   2  -2   5   1`]);
  });

  it('custom queries follow their atom', () => {
    expect(propsOf(save(v2(['M  MRV SMA   3 [#6;r9]', 'M  MRV SMA   4 [#8; a]'])))).toEqual(['M  MRV SMA   2 [#6;r9]', 'M  MRV SMA   5 [#8; a]']);
  });

  it.each([['another M  MRV line', ['M  MRV XXX   3 [#6]']], ['two for an atom', ['M  MRV SMA   3 [#6]', 'M  MRV SMA   3 [#7]']], ['one for a missing atom', ['M  MRV SMA   9 [#6]']]])(
    'custom queries: %s still protects the file', (_name, props) => { expect(read(v2(props)).unsupported).toEqual(['property M  MRV']); });

  it('an R# keeps its R-group numbers in V2000', () => {
    expect(propsOf(save(v2(['M  RGP  2   3   1   3   4'], 'R#')))).toEqual(['M  RGP  2   2   1   2   4']);
    expect(exportSvg(open(v2(['M  RGP  2   3   1   3   4'], 'R#')), new Map())).toContain('>R1,R4<');
  });

  it('an R# keeps its R-group numbers in V3000', () => {
    const text = v3({ symbol: 'R#', atom: ' RGROUPS=(2 1 4) ATTCHPT=1' });
    expect(save(text)).toContain('M  V30 2 R# 2.0000 0.0000 0.0000 0 RGROUPS=(2 1 4) ATTCHPT=1');
    expect(exportSvg(open(text), new Map())).toContain('>R1,R4<');
  });

  it('the R-group numbers of a shape are still dropped with a warning', () => {
    const r = read(v2(['M  RGP  2   6   1   3   2'], 'R#', { shape: true }));
    expect([r.unsupported, r.warnings]).toEqual([[], ['M  RGP on atom 6 ignored: not a chemical atom']]);
    expect(propsOf(writeMolfile(r.doc).split('\n'))).toEqual(['M  RGP  1   2   2']);
    const r3 = read(v3({ symbol: 'R#', atom: ' RGROUPS=(1 2)', shape: true }).replace('R# 9 1 0 0', 'R# 9 1 0 0 RGROUPS=(1 1)'));
    expect([r3.unsupported, r3.warnings]).toEqual([[], ['RGROUPS on atom 60 ignored: not a chemical atom']]);
    expect(writeMolfile(r3.doc)).toContain(' R# 2.0000 0.0000 0.0000 0 RGROUPS=(1 2)\n');
    expect(writeMolfile(r3.doc).match(/RGROUPS/g)).toHaveLength(1);
  });

  it('R-group numbers on an element still protect the file', () => {
    expect(read(v2(['M  RGP  1   3   1'])).unsupported).toEqual(['property M  RGP']);
    expect(read(v3({ atom: ' RGROUPS=(1 1)' })).unsupported).toEqual(['V3000 reference list']);
  });

  it('stay with their molecule when drawings are combined and molecules deleted', () => {
    const doc = open(v2(['M  ALS   3  2 F C   N   ', 'M  MRV SMA   4 [#8]', 'M  RBC  1   3  -2'], 'L'));
    expect(propsOf(writeMolfile(mergeDocs(doc, doc)).split('\n'))).toEqual([
      'M  ALS   2  2 F C   N   ', 'M  ALS   7  2 F C   N   ', 'M  MRV SMA   5 [#8]', 'M  MRV SMA  10 [#8]', 'M  RBC  2   2  -2   7  -2',
    ]);
    expect(propsOf(writeMolfile(without(doc, 'L')).split('\n'))).toEqual(['M  MRV SMA   2 [#8]']);
  });
});

describe('V3000 references between atoms', () => {
  it('ENDPTS follows its atoms', () => {
    expect(save(v3({ bond: ' ENDPTS=(2 30 50) ATTACH=ANY' }))).toContain('M  V30 1 1 1 2 ATTACH=ANY ENDPTS=(2 2 3)');
  });

  it('ATTCHORD follows its atoms', () => {
    expect(save(v3({ atom: ' CHG=1 ATTCHORD=(4 10 Al 50 Br)' }))).toContain('M  V30 2 S 2.0000 0.0000 0.0000 0 CHG=1 ATTCHORD=(4 1 Al 3 Br)');
  });

  it('LINKNODE follows its atoms', () => {
    const lines = save(v3({ rows: ['LINKNODE 1 4 2 30 10 30 50'] }));
    expect(lines.slice(lines.indexOf('M  V30 END BOND') + 1, lines.indexOf('M  V30 END CTAB'))).toEqual(['M  V30 LINKNODE 1 4 2 2 1 2 3']);
  });

  it.each([
    ['ENDPTS', v3({ bond: ' ENDPTS=(2 30 20) ATTACH=ALL' })],
    ['ATTCHORD', v3({ atom: ' ATTCHORD=(2 20 Al)' })],
    ['LINKNODE', v3({ rows: ['LINKNODE 1 4 1 30 20'] })],
  ])('%s makes one locked molecule of its atoms', (_name, text) => {
    expect(open(text).molecules).toHaveLength(1);
    save(text);
  });

  it('are combined and deleted with their molecule', () => {
    const doc = open(v3({ atom: ' ATTCHORD=(2 10 Al)', bond: ' ENDPTS=(1 50) ATTACH=ANY', rows: ['LINKNODE 1 4 1 30 10'] }));
    const merged = writeMolfile(mergeDocs(doc, doc));
    for (const part of ['ATTCHORD=(2 1 Al)', 'ATTCHORD=(2 6 Al)', 'ENDPTS=(1 3)', 'ENDPTS=(1 8)', 'LINKNODE 1 4 1 2 1', 'LINKNODE 1 4 1 7 6']) expect(merged).toContain(part);
    expect(writeMolfile(without(doc, 'S'))).not.toMatch(/ATTCHORD|ENDPTS|LINKNODE/);
  });

  it.each([
    ['a missing ENDPTS atom', v3({ bond: ' ENDPTS=(1 99) ATTACH=ANY' }), 'V3000 reference list'],
    ['a wrong ENDPTS count', v3({ bond: ' ENDPTS=(3 30 50) ATTACH=ANY' }), 'V3000 reference list'],
    ['ENDPTS on an atom', v3({ atom: ' ENDPTS=(1 30)' }), 'V3000 reference list'],
    ['an odd ATTCHORD', v3({ atom: ' ATTCHORD=(3 10 Al 50)' }), 'V3000 reference list'],
    ['another list', v3({ atom: ' FOO=(1 10)' }), 'V3000 reference list'],
    ['ENDPTS on a bond to a shape', v3({ shape: true }).replace('M  V30 4 1 60 30', 'M  V30 4 1 60 30 ENDPTS=(1 30) ATTACH=ANY'), 'V3000 reference list'],
    ['ENDPTS with a shape', v3({ shape: true, bond: ' ENDPTS=(2 30 60) ATTACH=ANY' }), 'V3000 reference list'],
    ['ATTCHORD on a shape', v3({ shape: true }).replace('R# 9 1 0 0', 'R# 9 1 0 0 ATTCHORD=(2 30 Al)'), 'V3000 reference list'],
    ['a LINKNODE with a missing atom', v3({ rows: ['LINKNODE 1 4 1 30 99'] }), 'V3000 LINKNODE row'],
    ['a LINKNODE with a wrong count', v3({ rows: ['LINKNODE 1 4 2 30 10'] }), 'V3000 LINKNODE row'],
    ['a LINKNODE with a shape', v3({ shape: true, rows: ['LINKNODE 1 4 1 30 60'] }), 'V3000 LINKNODE row'],
    ['an R-group block', v3({ rows: ['BEGIN RGROUP 1', 'END RGROUP'] }), 'V3000 RGROUP block'],
  ])('%s still protects the file', (_name, text, reason) => {
    expect(read(text).unsupported).toEqual([reason]);
  });
});

describe('the native format rejects', () => {
  const lists = () => toNative(open(v2(['M  ALS   3  2 F C   N   ', 'M  RGP  1   4   1'], 'L').replace(' O  ', ' R# ')));
  const links = () => toNative(open(v3({ atom: ' ATTCHORD=(2 10 Al)', bond: ' ENDPTS=(1 50) ATTACH=ANY', rows: ['LINKNODE 1 4 1 30 10'] })));
  const change = (native: any, edit: (n: any) => void) => { const copy = JSON.parse(JSON.stringify(native)); edit(copy); return () => fromNative(copy); };
  const atom = (n: any, symbol: string) => n.molecules.flatMap((m: any) => m.atoms).find((a: any) => a.symbol === symbol);
  it.each([
    ['an L atom without a list', lists, (n: any) => { delete atom(n, 'L').list; }],
    ['a list on another atom', lists, (n: any) => { atom(n, 'F').list = { not: false, symbols: ['C'] }; }],
    ['a list without symbols', lists, (n: any) => { atom(n, 'L').list.symbols = []; }],
    ['a list with a bad symbol', lists, (n: any) => { atom(n, 'L').list.symbols = ['C\n']; }],
    ['a custom query that spans lines', lists, (n: any) => { atom(n, 'F').smarts = 'a\nb'; }],
    ['a custom query in V3000', links, (n: any) => { atom(n, 'F').smarts = '[#6]'; }],
    ['an R-group number on an element', lists, (n: any) => { n.molecules.flatMap((m: any) => m.props)[0].atom = atom(n, 'F').id; }],
    ['a symbol with a space', lists, (n: any) => { atom(n, 'F').symbol = 'a b'; }],
    ['ATTCHORD with a missing atom', links, (n: any) => { atom(n, 'S').order[0].atom = 'nope'; }],
    ['ATTCHORD with a bad name', links, (n: any) => { atom(n, 'S').order[0].name = 'a)'; }],
    ['ENDPTS with a missing atom', links, (n: any) => { n.molecules[0].bonds[0].ends = ['nope']; }],
    ['a link node with a missing atom', links, (n: any) => { n.links[0].atoms = ['nope', 'nope']; }],
    ['a link node with an odd number of atoms', links, (n: any) => { n.links[0].atoms.pop(); }],
    ['references in V2000', links, (n: any) => { n.source.version = 2000; }],
  ])('%s', (_name, native, edit) => { expect(change(native(), edit)).toThrow('Unsupported format'); });
});

describe('implicit H in drawings with query features, as Indigo draws them', () => {
  // N–O is drawn NH and OH in an ordinary drawing; Indigo leaves out every implicit H once the drawing has a query.
  const labels = (text: string) => [...exportSvg(open(text), new Map()).matchAll(/data-atom="\d+">([^<]*)</g)].map((m) => m[1]).sort();
  it('an ordinary drawing shows them', () => {
    // the terminal C is CH3 (captured up to its subscript, like NH2)
    expect(labels(v2([], 'S'))).toEqual(['CH', 'F', 'NH', 'OH', 'S']);
  });
  it.each([
    ['atom A', v2([], 'A')], ['atom Q', v2([], 'Q')], ['atom X', v2([], 'X')],
    ['V2000 atom list', v2(['M  ALS   3  2 F C   N   '], 'L')], ['V3000 atom list', v3({ symbol: '[C,N]' })],
    ['ring bond count', v2(['M  RBC  1   3   2'])], ['substitution count', v2(['M  SUB  1   3   2'])], ['unsaturation', v2(['M  UNS  1   3   1'])],
    ['custom query', v2(['M  MRV SMA   3 [#16;R]'])], ['V3000 ring bond count', v3({ atom: ' RBCNT=2' })],
    ['V3000 substitution count', v3({ atom: ' SUBST=2' })], ['V3000 unsaturation', v3({ atom: ' UNSAT=1' })],
  ])('%s: no implicit H on any atom', (_name, text) => {
    expect(labels(text).filter((l) => /H/.test(l))).toEqual([]);
  });
  it.each([['*', '*'], ['G', 'G'], ['pseudo atom Pol', 'Pol']])('%s keeps them', (_name, symbol) => {
    expect(labels(v2([], symbol))).toEqual(expect.arrayContaining(['NH', 'OH']));
  });
});
