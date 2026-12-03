import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { readMolfile } from '../../src/io/molfileReader';
import { writeMolfile } from '../../src/io/molfileWriter';
import { fromNative, toNative } from '../../src/io/nativeFormat';
import { mergeDocs } from '../../src/model/merge';
import { reduce } from '../../src/model/reducer';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const read = (text: string) => readMolfile(text, catalog);
const TAIL = '  0'.repeat(12);
const atom = (x: number, symbol: string) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${symbol.padEnd(3)}${TAIL}`;

/** F (1) - C (3) and N (2) - O (4) are interleaved, so the writer renumbers atoms 2 and 3. */
const molfile = (props: string[], shape = false) => [
  '', '  test', '', `${shape ? '  5  3' : '  4  2'}  0  0  0  0  0  0  0  0999 V2000`,
  atom(0, 'F'), atom(5, 'N'), atom(1, 'C'), atom(6, 'O'), ...(shape ? [atom(3, 'R#')] : []),
  '  1  3  1  0  0  0  0', '  2  4  1  0  0  0  0', ...(shape ? ['  5  3  1  0  0  0  0'] : []),
  ...props, 'M  END', ...(shape ? ['> <PolymersList>', '4/95/1.00-1.00'] : []), '$$$$', '',
].join('\n');

/** The alias lines of a written molfile, with the element symbol in place of the atom number. */
function aliasesOf(text: string): [string, string][] {
  const lines = text.split('\n');
  return lines.flatMap((l, i): [string, string][] => {
    const m = /^A  ([ \d]{3})$/.exec(l);
    return m ? [[lines[3 + Number(m[1])].slice(31, 34).trim(), lines[i + 1]]] : [];
  });
}
const open = (props: string[], shape = false) => {
  const r = read(molfile(props, shape));
  expect([r.unsupported, r.warnings]).toEqual([[], []]);
  return r.doc;
};
const CHARGED = ['A    2', '', 'A    3', 'Resin', 'M  CHG  1   2   1'];

describe('atom aliases', () => {
  it('stay on their atoms when the atoms are renumbered, and so do the charges after them', () => {
    const out = writeMolfile(open(CHARGED));
    expect(aliasesOf(out)).toEqual([['C', 'Resin'], ['N', '']]);
    expect(out).toContain('\nA    2\nResin\nA    3\n\nM  CHG  1   3   1\nM  END\n');
  });

  it('are the same after a second save', () => {
    const once = writeMolfile(open(CHARGED));
    expect(writeMolfile(read(once).doc)).toBe(once);
  });

  it('are kept in a drawing with a shape bonded to the atom', () => {
    const doc = open(CHARGED, true);
    expect([doc.templates.length, doc.bonds.length]).toEqual([1, 1]);
    expect(aliasesOf(writeMolfile(doc))).toEqual([['C', 'Resin'], ['N', '']]);
  });

  it('go when their molecule is deleted', () => {
    const doc = open(CHARGED);
    const first = doc.molecules!.find((m) => m.atoms.some((a) => a.symbol === 'C'))!.id;
    const left = reduce(doc, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: [first] });
    expect(aliasesOf(writeMolfile(left))).toEqual([['N', '']]);
  });

  it('are kept when drawings are combined', () => {
    expect(aliasesOf(writeMolfile(mergeDocs(open(CHARGED), open(CHARGED)))))
      .toEqual([['C', 'Resin'], ['N', ''], ['C', 'Resin'], ['N', '']]);
  });

  it('are kept by the native format', () => {
    const doc = open(CHARGED);
    expect(fromNative(JSON.parse(JSON.stringify(toNative(doc))))).toEqual(doc);
  });

  it.each([7, 'two\nlines', 'two\rlines', 'M  END', '> <PolymersList>', '$$$$', 't_95_0'])('the native format rejects the alias %j', (alias) => {
    const native = JSON.parse(JSON.stringify(toNative(open([]))));
    native.molecules[0].atoms[0].alias = alias;
    expect(() => fromNative(native)).toThrow('Unsupported format');
  });

  it('the native format rejects an alias in a V3000 drawing, which could not be saved', () => {
    const native = toNative(open(CHARGED));
    expect(() => fromNative({ ...native, source: { version: 3000 } })).toThrow('Unsupported format');
  });

  it.each([
    ['marks a shape', ['A    3', 't_95_0']],
    ['marks a shape in the older form', ['A    3', 't_95']],
    ['contains a shape mark, which Chemotion takes for a shape too', ['A    3', 'x t_95_0']],
    ['is there twice', ['A    3', 'one', 'A    3', 'two']],
    ['looks like a property line', ['A    3', 'M  CHG  1   1   1']],
    ['looks like a data block', ['A    3', '> <PolymersList>']],
    ['has no text line', ['A    3']],
  ])('a file is still protected when an alias on a real atom %s', (_name, props) => {
    expect(read(molfile(props)).unsupported).toContain('alias on a chemical atom');
  });
});

// Ketcher draws a non-empty alias in place of the atom's label, as plain text and without implicit H.
describe('drawing atom aliases', () => {
  const SUB = (d: string) => `<tspan font-size="70%" dy="0.3em">${d}</tspan>`;
  /** SVG label markup by atom index (F 0, N 1, C 2, O 3; the alias goes on the C, atom 3 in the file). */
  const labels = async (props: string[]) => {
    const { exportSvg } = await import('../../src/io/svgExport');
    const r = read(molfile(props));
    expect(r.unsupported).toEqual([]);
    return Object.fromEntries([...exportSvg(r.doc, new Map()).matchAll(/data-atom="(\d+)">(.*?)<\/text>/g)].map((m) => [m[1], m[2]]));
  };
  it('draws the alias text in place of the atom label', async () => {
    expect(await labels(['A    3', 'Me'])).toEqual({ 0: 'F', 1: `NH${SUB('2')}`, 2: 'Me', 3: 'OH' });
  });
  it('keeps digits in an alias as plain text, not an H-count subscript', async () => {
    expect((await labels(['A    3', 'CH3']))[2]).toBe('CH3');
  });
  it('draws an atom with an empty alias as usual', async () => {
    expect((await labels(['A    3', '']))[2]).toBe(`CH${SUB('3')}`);
  });
  it('escapes an alias that looks like markup', async () => {
    const { exportSvg } = await import('../../src/io/svgExport');
    const svg = exportSvg(read(molfile(['A    3', '<b>x</b>'])).doc, new Map());
    expect(svg).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(svg).not.toContain('<b>');
  });
});
