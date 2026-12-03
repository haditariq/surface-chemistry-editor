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

type Bond = [number, number, number?];
interface File { symbols: string[]; bonds: Bond[]; props?: string[]; list?: string; blocks?: string[]; tails?: Record<number, string> }
const REST = '  0'.repeat(12);
/** Atoms sit at x = 2 * index; bonds are 1-based. */
const v2 = ({ symbols, bonds, props = [], list, blocks = [], tails = {} }: File) => [
  '', '  test', '', `${String(symbols.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...symbols.map((s, i) => `${(2 * i).toFixed(4).padStart(10)}    0.0000    0.0000 ${s.padEnd(3)}${tails[i] ?? REST}`),
  ...bonds.map(([a, b, t = 1]) => `${[a, b, t, 0].map((n) => String(n).padStart(3)).join('')}  0  0  0`),
  ...props, 'M  END', ...(list === undefined ? [] : ['> <PolymersList>', list]), ...blocks, '$$$$', '',
].join('\n');
const v3 = ({ symbols, bonds, list, tails = {} }: File) => [
  '', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
  `M  V30 COUNTS ${symbols.length} ${bonds.length} 0 0 0`, 'M  V30 BEGIN ATOM',
  ...symbols.map((s, i) => `M  V30 ${i + 1} ${s} ${2 * i} 0 0 0${tails[i] ?? ''}`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
  ...bonds.map(([a, b, t = 1], i) => `M  V30 ${i + 1} ${t} ${a} ${b}`),
  'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ...(list === undefined ? [] : ['> <PolymersList>', list]), '$$$$', '',
].join('\n');

const symbolsOf = (doc: Doc) => (doc.molecules ?? []).map((m) => m.atoms.map((a) => a.symbol).join(' '));
const shapesOf = (doc: Doc) => doc.templates.map((t) => [t.x, t.templateId, t.h, t.w]);
const listOf = (text: string) => /> <PolymersList>\n(.*)/.exec(text)?.[1];

// Two bonded shapes, then R#–O–C as Chemotion leaves it when the resin entry is lost on paste.
const RESIN: File = { symbols: ['R#', 'R#', 'R#', 'O', 'C'], bonds: [[2, 1], [3, 4], [4, 5]], list: '0/2/1.00-2.00 1/94/1.00-3.00' };

describe('an unlisted R# bonded to a chemical atom is a locked atom', () => {
  it.each([['V2000', v2], ['V3000', v3]] as const)('%s: opens, saves and reopens as the same atom', (_v, make) => {
    const first = read(make(RESIN));
    expect(first).toMatchObject({ unsupported: [], warnings: [] });
    expect(shapesOf(first.doc)).toEqual([[0, 2, 1, 2], [2, 94, 1, 3]]);
    expect(symbolsOf(first.doc)).toEqual(['R# O C']);
    expect(first.doc.molecules![0].bonds).toHaveLength(2);
    expect(first.doc.bonds).toHaveLength(1);
    const out = writeMolfile(first.doc);
    expect(listOf(out)).toBe('0/2/1.00-2.00 1/94/1.00-3.00');
    const again = read(out);
    expect(again).toMatchObject({ unsupported: [], warnings: [] });
    expect(shapesOf(again.doc)).toEqual(shapesOf(first.doc));
    expect(symbolsOf(again.doc)).toEqual(['R# O C']);
    expect(writeMolfile(again.doc)).toBe(out);
  });
  it('keeps the rest of the atom line, its properties and its place between the shapes', () => {
    const tail = ' 0  0  0  0  0  0  0  0  0  7  0  0';
    const text = v2({
      symbols: ['C', 'R#', 'R#', 'N'], bonds: [[1, 2], [1, 3], [3, 4]], tails: { 1: tail },
      props: ['M  CHG  2   2   1   4   1', 'M  ISO  1   2  13'], list: '2/2/1.00-2.00',
    });
    const { doc, unsupported, warnings } = read(text);
    expect({ unsupported, warnings }).toEqual({ unsupported: [], warnings: [] });
    expect(symbolsOf(doc)).toEqual(['C R#', 'N']);
    const out = writeMolfile(doc);
    expect(out).toContain(`    2.0000    0.0000    0.0000 R# ${tail}\n`);
    expect(out).toContain('M  CHG  2   2   1   4   1\nM  ISO  1   2  13\n');
    expect(listOf(out)).toBe('2/2/1.00-2.00');
  });
  it('labels follow the shapes, not the locked atoms before them', () => {
    const label = (n: number, t: string) => `${n}#k${n}#t_2_${n}#${JSON.stringify({ blocks: [{ key: `k${n}`, text: t, inlineStyleRanges: [] }], entityMap: {} })}`;
    const text = v2({
      symbols: ['R#', 'C', 'R#', 'R#'], bonds: [[1, 2], [3, 4]], list: '2/2/1.00-2.00 3/2/1.00-2.00',
      blocks: ['> <TextNode>', label(0, 'first'), label(1, 'second'), '> </TextNode>'],
    });
    const check = (doc: Doc) => expect(doc.labels.map((l) => [doc.templates.find((t) => t.id === l.node)!.x, l.runs[0].text]))
      .toEqual([[4, 'first'], [6, 'second']]);
    const { doc, unsupported } = read(text);
    expect(unsupported).toEqual([]);
    check(doc);
    check(read(writeMolfile(doc)).doc);
  });
  it('works without any shape, with several R# atoms, and through other locked atoms', () => {
    for (const list of [undefined, '']) {
      const r = read(v2({ symbols: ['C', 'R#', 'R#'], bonds: [[1, 2], [2, 3]], list }));
      expect(r.unsupported).toEqual([]);
      expect(r.doc.templates).toEqual([]);
      expect(symbolsOf(r.doc)).toEqual(['C R# R#']);
      expect(symbolsOf(read(writeMolfile(r.doc)).doc)).toEqual(['C R# R#']);
    }
  });
  it('keeps a bond the file already has between a shape and a locked atom', () => {
    const { doc, unsupported } = read(v2({ symbols: ['C', 'R#', 'R#'], bonds: [[1, 2], [2, 3, 2]], list: '2/2/1.00-2.00' }));
    expect(unsupported).toEqual([]);
    const locked = doc.molecules![0].atoms[1];
    expect(doc.bonds.map((b) => [b.type, b.from.node === locked.id])).toEqual([['double', true]]);
    const again = read(writeMolfile(doc));
    expect(again.unsupported).toEqual([]);
    expect(again.doc.bonds.map((b) => b.type)).toEqual(['double']);
    expect(symbolsOf(again.doc)).toEqual(['C R#']);
  });
  it('survives edits: no shapes left, the other molecule deleted, a new shape added', () => {
    const base = read(v2({ ...RESIN, symbols: [...RESIN.symbols, 'N'] })).doc;
    const resin = base.molecules!.find((m) => m.atoms.length === 3)!;
    const other = base.molecules!.find((m) => m !== resin)!;
    const noShapes = reduce(base, { type: 'deleteItems', templates: base.templates.map((t) => t.id), bonds: [], labels: [] });
    expect(symbolsOf(read(writeMolfile(noShapes)).doc)).toEqual(['R# O C', 'N']);
    const alone = reduce(base, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: [other.id] });
    expect(symbolsOf(read(writeMolfile(alone)).doc)).toEqual(['R# O C']);
    const added = reduce(base, { type: 'addTemplate', id: 'new', templateId: 95, w: 1, h: 1, at: [0, 5] });
    const r = read(writeMolfile(added));
    expect(r.unsupported).toEqual([]);
    expect(symbolsOf(r.doc)).toEqual(['R# O C', 'N']);
    expect(r.doc.templates.map((t) => t.templateId).sort((a, b) => a - b)).toEqual([2, 94, 95]);
  });
  it('survives Add to canvas and the native format', () => {
    const doc = read(v2(RESIN)).doc;
    expect(symbolsOf(doc)).toEqual(['R# O C']);
    const shapes = read(v2({ symbols: ['R#', 'R#'], bonds: [[1, 2]], list: '0/5/1.00-1.00 1/6/1.00-1.00' })).doc;
    for (const merged of [mergeDocs(shapes, doc), mergeDocs(doc, shapes), mergeDocs(doc, doc)]) {
      const r = read(writeMolfile(merged));
      expect(r.unsupported).toEqual([]);
      expect(r.doc.templates.map((t) => t.templateId).sort()).toEqual(merged.templates.map((t) => t.templateId).sort());
      expect(symbolsOf(r.doc)).toEqual(symbolsOf(merged));
    }
    expect(fromNative(JSON.parse(JSON.stringify(toNative(doc))))).toEqual(doc);
  });
  it('the native format rejects a molecule with only R# atoms, which a molfile would turn into beads', () => {
    const native = toNative(read(v2(RESIN)).doc);
    const m = native.molecules![0];
    const bad = { ...native, molecules: [{ ...m, atoms: m.atoms.slice(0, 1), bonds: [], props: [] }] };
    expect(() => fromNative(bad)).toThrow('Unsupported format');
  });
  it('is drawn as "R#" in the SVG, with no hydrogens, and no shape is made up for it', () => {
    const svg = exportSvg(read(v2({ symbols: ['R#', 'O', 'C'], bonds: [[1, 2], [2, 3]] })).doc, new Map());
    expect(svg.match(/R#/g)).toHaveLength(1);
    expect(svg).not.toMatch(/<image|R#H/);
  });
});

/** Opens text, expects no problems, and checks that saving and reopening gives the same file. */
const kept = (text: string): Doc => {
  const r = read(text);
  expect([r.unsupported, r.warnings]).toEqual([[], []]);
  const out = writeMolfile(r.doc);
  expect(writeMolfile(read(out).doc)).toBe(out);
  return r.doc;
};
const chain = (symbols: string[], more: Partial<File> = {}): File => ({ symbols, bonds: symbols.slice(1).map((_, i): Bond => [i + 1, i + 2]), ...more });

// These were protected before query atoms were kept: an unmarked placeholder bonded to the chemistry is now a locked atom.
describe('placeholders bonded to a chemical atom are locked atoms', () => {
  it.each(['A', 'Q', '*', 'R1', 'R', 'AH', 'Pol'])('%s with no entry', (sym) => {
    expect(symbolsOf(kept(v2(chain(['C', sym]))))).toEqual([`C ${sym}`]);
    expect(symbolsOf(kept(v3(chain(['C', sym]))))).toEqual([`C ${sym}`]);
  });
  it('an R# connected to the chemistry through another placeholder that is locked', () => {
    expect(symbolsOf(kept(v2({ symbols: ['C', 'A', 'R#'], bonds: [[1, 2], [2, 3]] })))).toEqual(['C A R#']);
  });
  it('an R# with an R-group number', () => {
    expect(writeMolfile(kept(v2(chain(['C', 'R#'], { props: ['M  RGP  1   2   1'] }))))).toContain('\nM  RGP  1   2   1\n');
    expect(writeMolfile(kept(v3(chain(['C', 'R#'], { tails: { 1: ' RGROUPS=(1 1)' } }))))).toContain(' R# 2.0000 0.0000 0.0000 0 RGROUPS=(1 1)\n');
  });
  it('an unlisted R# with the ordinary alias PS', () => {
    const doc = kept(v2({ ...RESIN, props: ['A    3', 'PS'] }));
    expect(doc.molecules![0].atoms[0]).toMatchObject({ symbol: 'R#', alias: 'PS' });
  });
});

describe('placeholders that stay protected', () => {
  it('an unlisted R# with the shape alias t_95_2', () => {
    expect(read(v2({ ...RESIN, props: ['A    3', 't_95_2'] })).unsupported).toEqual(['atom R#']);
  });
  it('an R# on its own, or bonded only to shapes or to other such R# atoms', () => {
    expect(read(v2({ symbols: ['C', 'R#'], bonds: [] })).unsupported).toEqual(['atom R#']);
    expect(read(v2({ symbols: ['C', 'R#', 'R#'], bonds: [[2, 3]] })).unsupported).toEqual(['atom R#']);
    // C–shape–R#: the only way to the carbon is through the shape.
    expect(read(v2(chain(['C', 'R#', 'R#'], { list: '1/2/1.00-2.00' }))).unsupported).toEqual(['atom R#']);
  });
  it('a list that does not match the atoms', () => {
    for (const list of ['0/2/1.00-2.00 1/94/1.00-3.00 0', '0/2/1.00-2.00 4/94/1.00-3.00', '1 2']) {
      expect(read(v2({ ...RESIN, list })).unsupported).toContain('PolymersList that does not match the atoms');
    }
  });
  it('a SurfaceChemistry block that is unusable, or that names the R# but does not fit', () => {
    const sc = (j: unknown) => ['> <SurfaceChemistry>', typeof j === 'string' ? j : JSON.stringify(j)];
    const shape = (atom: number) => ({ atom, template: 2, h: 1, w: 2 });
    for (const block of ['not json', { v: 9 }, { v: 2, shapes: [shape(0), shape(1), shape(2)], bonds: [] }, { v: 2, shapes: [shape(0)], bonds: [] }]) {
      expect(read(v2({ ...RESIN, blocks: sc(block) })).unsupported).toEqual(['atom R#']);
    }
  });
  it('columns on the locked atom that a property line hides', () => {
    const tail = ' 0  3  0  0  0  0  0  0  0  0  0  0';
    const text = v2(chain(['C', 'R#'], { tails: { 1: tail }, props: ['M  RAD  1   1   2'] }));
    expect(read(text).unsupported).toEqual(['atom columns hidden by M  CHG/RAD/ISO']);
  });
});

describe('files without chemical atoms are unchanged', () => {
  it('an unlisted R# is still a bead', () => {
    const { doc, unsupported } = read(v2({ symbols: ['R#', 'R#'], bonds: [[1, 2]], list: '0/2/1.00-2.00' }));
    expect(unsupported).toEqual([]);
    expect(doc.templates.map((t) => t.templateId)).toEqual([2, 95]);
    expect(doc.molecules).toBeUndefined();
  });
});
