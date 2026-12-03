import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { readMolfile } from '../../src/io/molfileReader';
import { writeMolfile } from '../../src/io/molfileWriter';
import { fromNative, toNative } from '../../src/io/nativeFormat';
import { mergeDocs } from '../../src/model/merge';
import { reduce } from '../../src/model/reducer';
import type { Doc } from '../../src/model/types';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const read = (text: string) => readMolfile(text, catalog);
const pad = (n: number) => String(n).padStart(3);
const REST = ' 0' + '  0'.repeat(11);

/**
 * Two interleaved molecules, F–C–S and N–O, so the writer has to renumber their atoms: file order F N C O S,
 * written order F C S N O. A shape (atom 6) can be bonded to S by bond 4, which is listed before that of N–O.
 */
const ATOMS: [string, number][] = [['F', 0], ['N', 5], ['C', 1], ['O', 6], ['S', 2]];
const BONDS = [[1, 3], [3, 5], [2, 4]];
const v2 = (props: string[], { shape = false } = {}) => [
  '', '  test', '', `${pad(shape ? 6 : 5)}${pad(shape ? 4 : 3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...ATOMS.map(([s, x]) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${s.padEnd(3)}${REST}`),
  ...(shape ? [`    3.0000    1.0000    0.0000 R# ${REST}`] : []),
  ...[...BONDS, ...(shape ? [[6, 5]] : [])].map(([a, b]) => `${pad(a)}${pad(b)}  1  0  0  0  0`),
  ...props, 'M  END', ...(shape ? ['> <PolymersList>', '5/95/1.00-1.00'] : []), '$$$$', '',
].join('\n');
const v3 = (groups: string[], { shape = false } = {}) => [
  '', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
  `M  V30 COUNTS ${shape ? 6 : 5} ${shape ? 4 : 3} ${groups.length} 0 0`, 'M  V30 BEGIN ATOM',
  ...ATOMS.map(([s, x], i) => `M  V30 ${10 * (i + 1)} ${s} ${x} 0 0 0`), ...(shape ? ['M  V30 60 R# 3 1 0 0'] : []),
  'M  V30 END ATOM', 'M  V30 BEGIN BOND',
  ...[...BONDS, ...(shape ? [[6, 5]] : [])].map(([a, b], i) => `M  V30 ${7 * (i + 1)} 1 ${10 * a} ${10 * b}`),
  'M  V30 END BOND', 'M  V30 BEGIN SGROUP', ...groups.map((g) => `M  V30 ${g}`), 'M  V30 END SGROUP',
  'M  V30 END CTAB', 'M  END', ...(shape ? ['> <PolymersList>', '5/95/1.00-1.00'] : []), '$$$$', '',
].join('\n');

const open = (text: string): Doc => {
  const r = read(text);
  expect([r.unsupported, r.warnings]).toEqual([[], []]);
  return r.doc;
};
/** The property lines of a written V2000 file. */
const propsOf = (text: string) => {
  const lines = text.split('\n');
  return lines.slice(4 + Number(lines[3].slice(0, 3)) + Number(lines[3].slice(3, 6)), lines.indexOf('M  END'));
};
/** The S-group rows of a written V3000 file, with the lines joined. */
const rowsOf = (text: string) => {
  const rows = text.split('\n').filter((l) => l.startsWith('M  V30 ')).map((l) => l.slice(7)).join('\n').replace(/-\n/g, '').split('\n');
  return rows.slice(rows.indexOf('BEGIN SGROUP') + 1, rows.indexOf('END SGROUP'));
};
const atomId = (doc: Doc, symbol: string) => doc.molecules!.flatMap((m) => m.atoms).find((a) => a.symbol === symbol)!.id;
const moleculeOf = (doc: Doc, symbol: string) => doc.molecules!.find((m) => m.atoms.some((a) => a.symbol === symbol))!;
const removeMolecule = (doc: Doc, symbol: string) =>
  reduce(doc, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: [moleculeOf(doc, symbol).id] });

const SRU = [
  'M  STY  1   1 SRU', 'M  SLB  1   1   1', 'M  SCN  1   1 HT', 'M  SMT   1 n', 'M  SAL   1  1   3', 'M  SBL   1  2   1   2',
  'M  SDI   1  4    0.5000   -1.0000    0.5000    1.0000', 'M  SDI   1  4    1.5000    1.0000    1.5000   -1.0000',
];
const DAT = [
  'M  STY  1   2 DAT', 'M  SLB  1   2   2', 'M  SAL   2  2   2   4',
  'M  SDT   2 Purity                          F', 'M  SDD   2     5.5000    2.0000    DA    ALL  1      1', 'M  SCD   2 about', 'M  SED   2 96 %',
];
const SRU3 = '1 SRU 1 ATOMS=(1 30) XBONDS=(2 7 14) BRKXYZ=(9 0.5 -1 0 0.5 1 0 0 0 0) BRKXYZ=(9 1.5 1 0 1.5 -1 0 0 0 0) CONNECT=HT LABEL=n';
const DAT3 = '2 DAT 2 ATOMS=(2 20 40) FIELDNAME="Purity of it" FIELDDISP="    5.5000    2.0000    DA    ALL  1       1  " FIELDDATA="96 %"';

describe('V2000 S-groups', () => {
  it('stay on their atoms and bonds when these are renumbered', () => {
    expect(propsOf(writeMolfile(open(v2([...SRU, ...DAT, 'M  SDS EXP  1   1']))))).toEqual([
      ...SRU.map((l) => l.replace('SAL   1  1   3', 'SAL   1  1   2').replace(/HT$/, 'HT ')),
      ...DAT.map((l) => l.replace('SAL   2  2   2   4', 'SAL   2  2   4   5')),
      'M  SDS EXP  1   1',
    ]);
  });

  it('are the same after a second save', () => {
    const once = writeMolfile(open(v2([...SRU, ...DAT, 'M  SDS EXP  2   1   2'])));
    expect(writeMolfile(open(once))).toBe(once);
  });

  it('keep every kind of reference', () => {
    const out = propsOf(writeMolfile(open(v2([
      'M  STY  3   7 SUP   5 COP   9 MUL', 'M  SLB  3   7   4   5   2   9   8', 'M  SST  1   5 RAN', 'M  SPL  1   5   7', 'M  SBT  1   5   1', 'M  SNC  1   5   2',
      'M  SAL   7  3   1   3   5', 'M  SBL   7  1   2', 'M  SBV   7   1   -0.7160    0.4134', 'M  SMT   7 Boc group', 'M  SCL   7 AA', 'M  SAP   7  2   3   5 Al   5   0 2',
      'M  SAL   5  1   5', 'M  SAL   9  2   2   4', 'M  SPA   9  1   4', 'M  SBL   9  1   3', 'M  SMT   9 2',
    ]))));
    expect(out).toEqual([
      'M  STY  1   1 SUP', 'M  SLB  1   1   4', 'M  SAL   1  3   1   2   3', 'M  SBL   1  1   2', 'M  SBV   1   1   -0.7160    0.4134',
      'M  SMT   1 Boc group', 'M  SCL   1 AA', 'M  SAP   1  1   2   3 Al', 'M  SAP   1  1   3   0 2 ',
      'M  STY  1   2 COP', 'M  SLB  1   2   2', 'M  SST  1   2 RAN', 'M  SPL  1   2   1', 'M  SBT  1   2   1', 'M  SNC  1   2   2', 'M  SAL   2  1   3',
      'M  STY  1   3 MUL', 'M  SLB  1   3   8', 'M  SAL   3  2   4   5', 'M  SPA   3  1   5', 'M  SBL   3  1   3', 'M  SMT   3 2',
    ]);
  });

  it('keep lists of more than 15 atoms', () => {
    const n = 40;
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const sal = [0, 15, 30].map((from) => ids.slice(from, from + 15)).map((part) => `M  SAL   1${pad(part.length)}${part.map((i) => ` ${pad(i)}`).join('')}`);
    const text = ['', '', '', `${pad(n)}  0  0  0  0  0  0  0  0  0999 V2000`, ...ids.map((i) => `${i.toFixed(4).padStart(10)}    0.0000    0.0000 C  ${REST}`),
      'M  STY  1   1 GEN', ...sal, 'M  END', ''].join('\n');
    expect(propsOf(writeMolfile(open(text)))).toEqual(['M  STY  1   1 GEN', ...sal]);
  });

  it.each([
    ['an unknown line', ['M  STY  1   1 SRU', 'M  SAL   1  1   3', 'M  CRS   1  1   1']],
    ['a line for a missing group', ['M  SAL   1  1   3']],
    ['a group without atoms', ['M  STY  1   1 SRU']],
    ['the same group twice', ['M  STY  2   1 SRU   1 GEN', 'M  SAL   1  1   3']],
    ['a wrong atom count', ['M  STY  1   1 SRU', 'M  SAL   1  2   3']],
    ['a missing atom', ['M  STY  1   1 SRU', 'M  SAL   1  1   9']],
    ['a missing bond', ['M  STY  1   1 SRU', 'M  SAL   1  1   3', 'M  SBL   1  1   9']],
    ['a missing parent', ['M  STY  1   1 SRU', 'M  SAL   1  1   3', 'M  SPL  1   1   4']],
    ['a group that is its own parent', ['M  STY  1   1 SRU', 'M  SAL   1  1   3', 'M  SPL  1   1   1']],
    ['a bracket without four numbers', ['M  STY  1   1 SRU', 'M  SAL   1  1   3', 'M  SDI   1  4    0.5000   -1.0000    0.5000']],
    ['a label position that is neither absolute nor relative', ['M  STY  1   1 DAT', 'M  SAL   1  1   3', 'M  SDD   1     5.5000    2.0000    D     ALL  1']],
    ['text that marks a shape', ['M  STY  1   1 SUP', 'M  SAL   1  1   3', 'M  SMT   1 t_95_0']],
  ])('a file with %s is still protected', (_name, props) => {
    expect(read(v2(props)).unsupported).toEqual(['S-group']);
  });

  it('a file with a shape in a group is still protected', () => {
    expect(read(v2(['M  STY  1   1 GEN', 'M  SAL   1  2   5   6'], { shape: true })).unsupported).toEqual(['S-group']);
  });

  it('an expanded mark for a missing group is ignored, as Ketcher can write one', () => {
    const r = read(v2([...SRU, 'M  SDS EXP  2   1   6']));
    expect(r.unsupported).toEqual([]);
    expect(r.warnings).toEqual(['M  SDS EXP for S-group 6 ignored: there is no such group']);
    expect(propsOf(writeMolfile(r.doc))).toContain('M  SDS EXP  1   1');
  });
});

describe('V3000 S-groups', () => {
  it('stay on their atoms and bonds when these are renumbered', () => {
    const out = writeMolfile(open(v3([SRU3, DAT3])));
    expect(rowsOf(out)).toEqual([
      '1 SRU 1 ATOMS=(1 2) XBONDS=(2 1 2) BRKXYZ=(9 0.5000 -1.0000 0 0.5000 1.0000 0 0 0 0) BRKXYZ=(9 1.5000 1.0000 0 1.5000 -1.0000 0 0 0 0) CONNECT=HT LABEL=n',
      '2 DAT 2 ATOMS=(2 4 5) FIELDNAME="Purity of it" FIELDDISP="    5.5000    2.0000    DA    ALL  1       1  " FIELDDATA="96 %"',
    ]);
    expect(out).toContain('M  V30 COUNTS 5 3 2 0 0\n');
    expect(out.split('\n').every((l) => l.length <= 80)).toBe(true);
    expect(writeMolfile(open(out))).toBe(out);
  });

  it('keep every kind of reference', () => {
    expect(rowsOf(writeMolfile(open(v3([
      '4 SUP 4 ATOMS=(3 10 30 50) XBONDS=(1 14) CSTATE=(4 7 -1.1 -0 0) LABEL="a ""b"" (c)" CLASS=AA ESTATE=E SAP=(3 30 50 Al) SAP=(3 50 0 2)',
      '9 COP 0 ATOMS=(1 50) PARENT=4 SUBTYPE=RAN BRKTYP=PAREN',
      '2 MUL 6 ATOMS=(2 20 40) PATOMS=(1 40) CBONDS=(1 21) MULT=2',
    ]))))).toEqual([
      '1 SUP 4 ATOMS=(3 1 2 3) XBONDS=(1 2) CSTATE=(4 1 -1.1 -0 0) LABEL="a ""b"" (c)" CLASS=AA ESTATE=E SAP=(3 2 3 Al) SAP=(3 3 0 2)',
      '2 COP 0 ATOMS=(1 3) PARENT=1 SUBTYPE=RAN BRKTYP=PAREN',
      '3 MUL 6 ATOMS=(2 4 5) PATOMS=(1 5) CBONDS=(1 3) MULT=2',
    ]);
  });

  it.each([
    ['an unknown key', '1 SRU 1 ATOMS=(1 30) XBHEAD=(1 7)'],
    ['a default row', 'DEFAULT CLASS=AA'],
    ['no atoms', '1 SRU 1 LABEL=n'],
    ['a wrong atom count', '1 SRU 1 ATOMS=(2 30)'],
    ['a missing atom', '1 SRU 1 ATOMS=(1 99)'],
    ['a missing bond', '1 SRU 1 ATOMS=(1 30) XBONDS=(1 99)'],
    ['a missing parent', '1 SRU 1 ATOMS=(1 30) PARENT=5'],
    ['a bracket that is not flat', '1 SRU 1 ATOMS=(1 30) BRKXYZ=(9 0 0 1 0 0 0 0 0 0)'],
    ['an open quote', '1 SUP 1 ATOMS=(1 30) LABEL="n'],
  ])('a file with %s is still protected', (_name, row) => {
    expect(read(v3([row])).unsupported).toEqual(['S-group']);
  });

  it('a file with templates is still protected', () => {
    const text = v3([SRU3]).replace('M  V30 END CTAB', 'M  V30 END CTAB\nM  V30 BEGIN TEMPLATE\nM  V30 END TEMPLATE');
    expect(read(text).unsupported).toEqual(['V3000 TEMPLATE block']);
  });
});

describe.each([
  ['V2000', v2([...SRU, ...DAT]), v2(['M  STY  1   1 GEN', 'M  SAL   1  2   2   5']), propsOf],
  ['V3000', v3([SRU3, DAT3]), v3(['1 GEN 1 ATOMS=(2 20 50)']), rowsOf],
] as const)('S-groups in a %s drawing', (version, text, across, linesOf) => {
  it('make one locked molecule of all their atoms, even without a bond between them', () => {
    expect(open(text).molecules).toHaveLength(2);
    const doc = open(across);
    expect(doc.molecules!.map((m) => m.atoms.map((a) => a.symbol))).toEqual([['F', 'N', 'C', 'O', 'S']]);
    expect(writeMolfile(open(writeMolfile(doc)))).toBe(writeMolfile(doc));
  });

  it('make one locked molecule with their parent', () => {
    const parents = version === 'V2000'
      ? v2(['M  STY  2   1 GEN   2 GEN', 'M  SPL  1   2   1', 'M  SAL   1  1   3', 'M  SAL   2  1   4'])
      : v3(['1 GEN 1 ATOMS=(1 30)', '2 GEN 2 ATOMS=(1 40) PARENT=1']);
    expect(open(parents).molecules).toHaveLength(1);
  });

  it('are moved with their molecule, and only with it', () => {
    const doc = open(text);
    const moved = reduce(doc, { type: 'moveNodes', ids: [], molecules: [moleculeOf(doc, 'C').id], delta: [10, 2] });
    const out = linesOf(writeMolfile(moved)).join('\n');
    expect(out).toMatch(/10\.5000 +1\.0000 +(0 )?10\.5000 +3\.0000/);
    expect(out).toContain('    5.5000    2.0000    DA');
    const other = reduce(doc, { type: 'moveNodes', ids: [], molecules: [moleculeOf(doc, 'N').id], delta: [10, 2] });
    expect(linesOf(writeMolfile(other)).join('\n')).toContain('   15.5000    4.0000    DA');
    expect(linesOf(writeMolfile(other)).join('\n')).toMatch(/0\.5000 +-1\.0000 +(0 )?0\.5000 +1\.0000/);
  });

  it('keep a relative label position and an empty bracket when they are moved', () => {
    const doc = open(text.replace('    DA    ', '    DR    ').replace(/0\.5000 {3}-1\.0000 {4}0\.5000 {4}1\.0000/, '0.0000    0.0000    0.0000    0.0000').replace('(9 0.5 -1 0 0.5 1 0', '(9 0 0 0 0 0 0'));
    const moved = reduce(doc, { type: 'moveNodes', ids: [], molecules: doc.molecules!.map((m) => m.id), delta: [10, 2] });
    const out = linesOf(writeMolfile(moved)).join('\n');
    expect(out).toContain('    5.5000    2.0000    DR');
    expect(out).toMatch(/0\.0000 +0\.0000 +(0 )?0\.0000 +0\.0000/);
    expect(out).toMatch(/11\.5000 +3\.0000/);
  });

  it('are removed with their molecule, and the rest is renumbered', () => {
    const left = removeMolecule(open(text), 'C');
    const out = linesOf(writeMolfile(left)).join('\n');
    expect(out).not.toContain('SRU');
    expect(out).toMatch(version === 'V2000' ? /^M {2}STY {2}1 {3}1 DAT\nM {2}SLB {2}1 {3}1 {3}2\nM {2}SAL {3}1 {2}2 {3}1 {3}2\n/ : /^1 DAT 2 ATOMS=\(2 1 2\) /);
    expect(writeMolfile(removeMolecule(left, 'N'))).not.toMatch(/SGROUP|STY/);
  });

  it('are added with new numbers when drawings are combined', () => {
    const merged = mergeDocs(open(text), open(text));
    const out = writeMolfile(merged);
    expect(merged.sgroups).toHaveLength(4);
    if (version === 'V2000') {
      expect(linesOf(out).filter((l) => /STY|SLB|SAL|SBL/.test(l))).toEqual([
        'M  STY  1   1 SRU', 'M  SLB  1   1   1', 'M  SAL   1  1   2', 'M  SBL   1  2   1   2',
        'M  STY  1   2 DAT', 'M  SLB  1   2   2', 'M  SAL   2  2   4   5',
        'M  STY  1   3 SRU', 'M  SLB  1   3   3', 'M  SAL   3  1   7', 'M  SBL   3  2   4   5',
        'M  STY  1   4 DAT', 'M  SLB  1   4   4', 'M  SAL   4  2   9  10',
      ]);
    } else {
      expect(linesOf(out).map((l) => l.split(' ').slice(0, 5).join(' '))).toEqual(['1 SRU 1 ATOMS=(1 2)', '2 DAT 2 ATOMS=(2 4', '3 SRU 3 ATOMS=(1 7)', '4 DAT 4 ATOMS=(2 9']);
      expect(linesOf(out)[2]).toContain('XBONDS=(2 4 5)');
    }
    // The second drawing starts 1 unit to the right of the first (x from 0 to 6).
    const brackets = linesOf(out).filter((l) => /SDI|BRKXYZ/.test(l)).join('\n');
    expect(brackets).toContain('7.5000');
    expect(read(out).unsupported).toEqual([]);
  });

  it('come along when a drawing is added to one without molecules', () => {
    const base: Doc = { templates: [], bonds: [], labels: [] };
    expect(linesOf(writeMolfile(mergeDocs(base, open(text))))).toEqual(linesOf(writeMolfile(open(text))));
  });

  it('are kept by the native format', () => {
    const doc = open(text);
    expect(fromNative(JSON.parse(JSON.stringify(toNative(doc))))).toEqual(doc);
  });

  it.each([
    ['that are not a list', () => ({})],
    ['without atoms', (g: any) => [{ ...g, fields: [] }]],
    ['with an atom that is not in the drawing', (g: any) => [{ ...g, fields: [{ tag: g.fields.find((f: any) => f.atoms).tag, atoms: ['nope'] }] }]],
    ['with a bond that is not in the drawing', (g: any) => [{ ...g, fields: g.fields.map((f: any) => (f.bonds ? { ...f, bonds: ['nope'] } : f)) }]],
    ['with the same id twice', (g: any) => [g, g]],
    ['with an unknown field', (g: any) => [{ ...g, fields: [...g.fields, { tag: 'XXX', text: '' }] }]],
    ['with text that spans lines', (g: any) => [{ ...g, fields: [...g.fields, { tag: version === 'V2000' ? 'SMT' : 'LABEL', text: 'a\nb' }] }]],
    ['with an unknown parent', (g: any) => [{ ...g, fields: [...g.fields, { tag: version === 'V2000' ? 'SPL' : 'PARENT', parent: 'nope' }] }]],
    ['with a bad type', (g: any) => [{ ...g, type: 'SRU\n' }]],
    ['with a bad position', (g: any) => [{ ...g, fields: g.fields.map((f: any) => (f.at ? { ...f, at: ['x'] } : f)) }]],
  ])('the native format rejects groups %s', (_name, change) => {
    const native = toNative(open(text));
    expect(() => fromNative({ ...native, sgroups: change(native.sgroups![0]) })).toThrow('Unsupported format');
  });

  it('the native format rejects a group that spans two molecules', () => {
    const native = toNative(open(text));
    const doc = open(text);
    const all = native.molecules!.flatMap((m) => m.atoms.map((a) => a.id));
    expect(all).toHaveLength(doc.molecules!.flatMap((m) => m.atoms).length);
    const sgroups = [{ ...native.sgroups![0], fields: native.sgroups![0].fields.map((f) => (f.atoms ? { ...f, atoms: all } : f)) }];
    expect(() => fromNative({ ...native, sgroups })).toThrow('Unsupported format');
  });
});

describe.each([
  ['V2000', v2(['M  STY  1   1 SUP', 'M  SAL   1  2   3   5', 'M  SBL   1  2   1   4'], { shape: true }), v2(['M  STY  1   1 SUP', 'M  SAL   1  2   3   5']), propsOf, 'M  SBL   1  2   1   4', 'M  SBL   1  1   1', 'SBL'],
  ['V3000', v3(['1 SUP 1 ATOMS=(2 30 50) XBONDS=(2 7 28)'], { shape: true }), v3(['1 SUP 1 ATOMS=(2 30 50)']), rowsOf, 'XBONDS=(2 1 4)', 'XBONDS=(1 1)', 'XBONDS'],
] as const)('a shape bonded to an S-group in a %s drawing', (_version, text, unlisted, linesOf, both, without, tag) => {
  it('keeps its bond in the list of the group', () => {
    const doc = open(text);
    expect([doc.templates.length, doc.bonds.length]).toEqual([1, 1]);
    const out = writeMolfile(doc);
    expect(linesOf(out).join('\n')).toContain(both);
    expect(writeMolfile(open(out))).toBe(out);
  });

  it('leaves the list when its bond or the shape is deleted', () => {
    const doc = open(text);
    const remove = (items: { templates?: string[]; bonds?: string[] }) =>
      linesOf(writeMolfile(reduce(doc, { type: 'deleteItems', templates: [], bonds: [], labels: [], ...items }))).join('\n');
    expect(remove({ bonds: [doc.bonds[0].id] })).toContain(without);
    expect(remove({ templates: [doc.templates[0].id] })).toContain(without);
  });

  it('joins the list when a bond is drawn, but only if the group has a list', () => {
    const bonded = (doc: Doc, symbol: string) => reduce({ ...doc, templates: [...doc.templates, { id: 'new', templateId: 95, x: 2, y: 3, w: 1, h: 1 }] },
      { type: 'connect', id: 'b', from: { node: 'new', anchor: [0, 0] }, to: { node: atomId(doc, symbol), anchor: [0, 0] }, bondType: 'single' });
    const lists = (doc: Doc) => doc.sgroups!.flatMap((g) => g.fields.flatMap((f) => (f.tag === tag ? f.bonds! : [])));
    expect(lists(bonded(open(text), 'C')).slice(2)).toEqual(['b']);
    expect(lists(bonded(open(text), 'N'))).toHaveLength(2);
    expect(lists(bonded(open(unlisted), 'C'))).toEqual([]);
  });
});
