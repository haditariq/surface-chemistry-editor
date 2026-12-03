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

/** Atom ids are out of order, and the two molecules are interleaved, so the writer has to renumber them. */
const molfile = (groups: string[], { shape = false } = {}) => [
  '', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
  `M  V30 COUNTS ${shape ? 5 : 4} ${shape ? 3 : 2} 0 0 0`, 'M  V30 BEGIN ATOM',
  'M  V30 40 F 0 0 0 0', 'M  V30 10 N 5 0 0 0', 'M  V30 30 C 1 0 0 0', 'M  V30 20 O 6 0 0 0',
  ...(shape ? ['M  V30 50 R# 3 3 0 0'] : []),
  'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 30 40 CFG=1', 'M  V30 2 1 10 20',
  ...(shape ? ['M  V30 3 1 50 30'] : []),
  'M  V30 END BOND',
  ...(groups.length ? ['M  V30 BEGIN COLLECTION', ...groups.map((g) => `M  V30 ${g}`), 'M  V30 END COLLECTION'] : []),
  'M  V30 END CTAB', 'M  END',
  ...(shape ? ['> <PolymersList>', '4/95/1.00-1.00'] : []), '$$$$', '',
].join('\n');

/** The groups of a written molfile with element symbols in place of atom numbers. */
function groupsOf(text: string): string[] {
  const rows = text.split('\n').filter((l) => l.startsWith('M  V30 ')).map((l) => l.slice(7)).join('\n').replace(/-\n/g, '').split('\n');
  const between = (name: string) => (rows.includes(`BEGIN ${name}`) ? rows.slice(rows.indexOf(`BEGIN ${name}`) + 1, rows.indexOf(`END ${name}`)) : []);
  const symbol = new Map(between('ATOM').map((r) => r.split(' ')).map((f) => [f[0], f[1]]));
  return between('COLLECTION').map((row) => {
    const [, kind, list] = /^MDLV30\/(\w+) ATOMS=\((.*)\)$/.exec(row)!;
    const [n, ...atoms] = list.split(' ');
    expect(atoms).toHaveLength(Number(n));
    return `${kind} ${atoms.map((a) => symbol.get(a)).join(' ')}`;
  });
}
const open = (groups: string[], opts = {}): Doc => {
  const r = read(molfile(groups, opts));
  expect([r.unsupported, r.warnings]).toEqual([[], []]);
  return r.doc;
};
const ALL = ['MDLV30/STEABS ATOMS=(1 30)', 'MDLV30/STERAC1 ATOMS=(2 40 10)', 'MDLV30/STEREL2 ATOMS=(1 20)'];

describe('stereo groups', () => {
  it('stay on their atoms when the atoms are renumbered', () => {
    expect(groupsOf(writeMolfile(open(ALL)))).toEqual(['STEABS C', 'STERAC1 F N', 'STEREL2 O']);
  });

  it('are the same after a second save', () => {
    const once = writeMolfile(open(ALL));
    expect(writeMolfile(read(once).doc)).toBe(once);
  });

  it('stay on their atoms in a drawing with a shape bonded to the molecule', () => {
    const { doc, unsupported } = read(molfile(ALL, { shape: true }));
    expect(unsupported).toEqual([]);
    expect([doc.templates.length, doc.bonds.length]).toEqual([1, 1]);
    expect(groupsOf(writeMolfile(doc))).toEqual(['STEABS C', 'STERAC1 F N', 'STEREL2 O']);
  });

  it('stay on their atoms when a shape is added and bonded to one of them', () => {
    const doc = open(ALL);
    const carbon = doc.molecules!.flatMap((m) => m.atoms).find((a) => a.symbol === 'C')!.id;
    const withShape: Doc = { ...doc, templates: [{ id: 't', templateId: 95, x: 3, y: 3, w: 1, h: 1 }] };
    const bonded = reduce(withShape, { type: 'connect', id: 'b', from: { node: 't', anchor: [0, 0] }, to: { node: carbon, anchor: [0, 0] }, bondType: 'single' });
    expect(bonded.bonds).toHaveLength(1);
    expect(groupsOf(writeMolfile(bonded))).toEqual(['STEABS C', 'STERAC1 F N', 'STEREL2 O']);
  });

  it('keep only the atoms that are left when a molecule is deleted', () => {
    const doc = open(ALL);
    const first = doc.molecules!.find((m) => m.atoms.some((a) => a.symbol === 'C'))!.id;
    const left = reduce(doc, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: [first] });
    expect(groupsOf(writeMolfile(left))).toEqual(['STERAC1 N', 'STEREL2 O']);
  });

  it('leave no empty block behind', () => {
    const doc = open(['MDLV30/STEABS ATOMS=(1 30)']);
    const first = doc.molecules!.find((m) => m.atoms.some((a) => a.symbol === 'C'))!.id;
    const left = reduce(doc, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: [first] });
    expect(writeMolfile(left)).not.toContain('COLLECTION');
  });

  it('are written on lines of at most 80 characters', () => {
    const n = 60;
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const text = ['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${n} 0 0 0 0`, 'M  V30 BEGIN ATOM',
      ...ids.map((i) => `M  V30 ${i} C ${i} 0 0 0`), 'M  V30 END ATOM', 'M  V30 BEGIN COLLECTION',
      `M  V30 MDLV30/STERAC1 ATOMS=(${n} ${ids.slice(0, 20).join(' ')} -`, `M  V30 ${ids.slice(20).join(' ')})`,
      'M  V30 END COLLECTION', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    const r = read(text);
    expect(r.unsupported).toEqual([]);
    const out = writeMolfile(r.doc);
    expect(out.split('\n').every((l) => l.length <= 80)).toBe(true);
    expect(groupsOf(out)).toEqual([`STERAC1 ${Array(n).fill('C').join(' ')}`]);
  });

  it('of two drawings stay apart when they are combined, except absolute ones', () => {
    const merged = mergeDocs(open(ALL), open(ALL));
    expect(groupsOf(writeMolfile(merged))).toEqual([
      'STEABS C C', 'STERAC1 F N', 'STEREL2 O', 'STERAC2 F N', 'STEREL3 O',
    ]);
  });

  it('come along when a drawing is added to one without molecules', () => {
    const base: Doc = { templates: [{ id: 't', templateId: 95, x: 0, y: 0, w: 1, h: 1 }], bonds: [], labels: [] };
    expect(groupsOf(writeMolfile(mergeDocs(base, open(ALL))))).toEqual(['STEABS C', 'STERAC1 F N', 'STEREL2 O']);
  });

  it('are kept by the native format', () => {
    const doc = open(ALL);
    expect(fromNative(JSON.parse(JSON.stringify(toNative(doc))))).toEqual(doc);
  });

  it.each([
    ['an unknown kind', [{ kind: 'XYZ', atoms: ['A'] }]],
    ['an atom that is not in the drawing', [{ kind: 'ABS', atoms: ['nope'] }]],
    ['no atoms', [{ kind: 'ABS', atoms: [] }]],
    ['an absolute group with a number', [{ kind: 'ABS', group: 1, atoms: ['A'] }]],
    ['a racemic group without a number', [{ kind: 'RAC', atoms: ['A'] }]],
    ['a group number below 1', [{ kind: 'REL', group: 0, atoms: ['A'] }]],
    ['an atom in two groups', [{ kind: 'ABS', atoms: ['A'] }, { kind: 'RAC', group: 1, atoms: ['A'] }]],
    ['the same group twice', [{ kind: 'RAC', group: 1, atoms: ['A'] }, { kind: 'RAC', group: 1, atoms: ['B'] }]],
    ['something other than a list', {}],
  ])('the native format rejects %s', (_name, stereo) => {
    const doc = open([]);
    const [a, b] = doc.molecules![0].atoms.map((x) => x.id);
    const named = JSON.parse(JSON.stringify(stereo).replace(/"A"/g, JSON.stringify(a)).replace(/"B"/g, JSON.stringify(b)));
    expect(() => fromNative({ ...toNative(doc), stereo: named })).toThrow('Unsupported format');
  });

  it('the native format rejects groups in a V2000 drawing, which could not be saved', () => {
    const native = toNative(open(['MDLV30/STEABS ATOMS=(1 30)']));
    expect(() => fromNative({ ...native, source: { version: 2000 } })).toThrow('Unsupported format');
  });

  it.each([
    ['another collection', ['MDLV30/HILITE ATOMS=(1 30)']],
    ['a user collection', ['MYAPP/THING ATOMS=(1 30)']],
    ['a group with bonds', ['MDLV30/STEABS ATOMS=(1 30) BONDS=(1 1)']],
    ['a wrong atom count', ['MDLV30/STEABS ATOMS=(2 30)']],
    ['no atoms', ['MDLV30/STEABS ATOMS=(0)']],
    ['a missing atom', ['MDLV30/STEABS ATOMS=(1 99)']],
    ['a racemic group without a number', ['MDLV30/STERAC ATOMS=(1 30)']],
    ['a racemic group 0', ['MDLV30/STERAC0 ATOMS=(1 30)']],
    ['an absolute group with a number', ['MDLV30/STEABS1 ATOMS=(1 30)']],
    ['an atom in two groups', ['MDLV30/STEABS ATOMS=(1 30)', 'MDLV30/STERAC1 ATOMS=(1 30)']],
    ['the same atom twice', ['MDLV30/STEABS ATOMS=(2 30 30)']],
    ['the same group twice', ['MDLV30/STERAC1 ATOMS=(1 30)', 'MDLV30/STERAC1 ATOMS=(1 40)']],
    ['one readable and one unknown row', ['MDLV30/STEABS ATOMS=(1 30)', 'MDLV30/HILITE ATOMS=(1 40)']],
  ])('a file with %s is still protected', (_name, groups) => {
    expect(read(molfile(groups)).unsupported).toEqual(['V3000 COLLECTION block']);
  });

  it('a file with a group on a shape is still protected', () => {
    expect(read(molfile(['MDLV30/STEABS ATOMS=(1 50)'], { shape: true })).unsupported).toEqual(['V3000 COLLECTION block']);
  });
});
