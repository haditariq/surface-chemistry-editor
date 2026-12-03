import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { installEmbedApi } from '../../src/api/embed';
import type { SurfaceEditorApi } from '../../src/api/embed';
import { parseAny } from '../../src/io/fileIO';
import { readMolfile } from '../../src/io/molfileReader';
import { EMPTY_DOC } from '../../src/model/types';
import type { Doc } from '../../src/model/types';

// A file that cannot be read completely must never become a blank or partial drawing that a save would
// write over the original: it is refused (Open dialog) or kept unchanged (host API).

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const read = (text: string) => readMolfile(text, catalog);
const damaged = (text: string) => (read(text) as { damaged?: string[] }).damaged ?? [];

const p = (n: number, w = 3) => String(n).padStart(w);
const atomRow = (x: number, el: string) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
const bondRow = (a: number, b: number, t = 1) => `${p(a)}${p(b)}${p(t)}  0  0  0  0`;
/** V2000 lines: header, counts, atoms, bonds, M  END and a PolymersList for the R# atoms. */
function v2(atoms: string[], bonds: number[][], o: { counts?: [number, number]; list?: string; end?: boolean } = {}): string[] {
  const [na, nb] = o.counts ?? [atoms.length, bonds.length];
  return ['', '  test', '', `${p(na)}${p(nb)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map((el, k) => atomRow(k, el)), ...bonds.map(([a, b, t]) => bondRow(a, b, t)),
    ...(o.end === false ? [] : ['M  END']), ...(o.list ? ['> <PolymersList>', o.list] : []), '$$$$'];
}
const join = (lines: string[]) => `${lines.join('\n')}\n`;
// Shapes only, and shapes with a molecule.
const pure = v2(['R#', 'R#', 'R#'], [[1, 2], [2, 3]], { list: '0/95/1.00-1.00 1/95/1.00-1.00 2/96/1.00-2.00' });
const mixed = v2(['C', 'N', 'O', 'R#'], [[1, 2], [2, 3], [3, 4]], { list: '3/95/1.00-1.00' });
const without = (lines: string[], i: number) => lines.filter((_, k) => k !== i);
const replace = (lines: string[], i: number, line: string) => lines.map((l, k) => (k === i ? line : l));

/** V3000 file with the given ATOM and BOND rows (without the M  V30 prefix). */
function v3(atoms: string[], bonds: string[], o: { counts?: string; tail?: string[] } = {}): string {
  const rows = [`COUNTS ${o.counts ?? `${atoms.length} ${bonds.length} 0 0 0`}`, 'BEGIN ATOM', ...atoms, 'END ATOM',
    'BEGIN BOND', ...bonds, 'END BOND', 'END CTAB'];
  return join(['', '  test', '', '  0  0  0  0  0  0  0  0  0  0  0 V3000', 'M  V30 BEGIN CTAB',
    ...rows.map((r) => `M  V30 ${r}`), 'M  END', ...(o.tail ?? ['> <PolymersList>', '2/95/1.00-1.00', '$$$$'])]);
}
const v3Atoms = ['1 C 0 0 0 0', '2 N 1 0 0 0', '3 R# 2 0 0 0'];
const v3Bonds = ['1 1 1 2', '2 1 2 3'];

describe('R-C1: text that is not a readable molfile', () => {
  it.each([
    ['text without a counts line', 'hello world'],
    ['JSON that is not a drawing', '{"a":1}'],
    ['control characters', '\u0000\u0001garbage\n\n\n'],
    ['a counts line without numbers', '\n\n\n         0  0  0  0  0  0  0  0999 V2000\nM  END\n'],
  ])('%s is damaged, not an empty drawing', (_n, text) => {
    expect(damaged(text)).not.toEqual([]);
  });

  it('any error while reading marks the file as damaged', () => {
    const broken = join(mixed);
    const spy = vi.spyOn(String.prototype, 'split').mockImplementationOnce(() => { throw new Error('boom'); });
    try {
      expect(damaged(broken)).not.toEqual([]);
    } finally { spy.mockRestore(); }
  });
});

describe('R-C4: V2000 tables that are incomplete or malformed', () => {
  const atomsAt = 4;
  const bondsAt = (na: number) => atomsAt + na;
  it.each([
    ['a shape-only file cut off inside the atom rows', join(pure.slice(0, atomsAt + 2))],
    ['a shape-only file cut off inside the bond rows', join(pure.slice(0, bondsAt(3) + 1))],
    ['a mixed file cut off inside the bond rows', join(mixed.slice(0, bondsAt(4) + 2))],
    ['a shape-only file with an atom row missing', join(without(pure, atomsAt + 1))],
    ['a mixed file with an atom row missing', join(without(mixed, atomsAt + 1))],
    ['a shape-only file with a bond row missing', join(without(pure, atomsAt + 3))],
    ['a mixed file with a bond row missing', join(without(mixed, atomsAt + 4))],
    ['an unreadable bond row', join(replace(mixed, atomsAt + 4, '  1  x  1  0  0  0  0'))],
    ['a bond to a missing atom', join(replace(mixed, atomsAt + 4, bondRow(1, 9)))],
    ['a bond to atom 0', join(replace(pure, atomsAt + 3, bondRow(0, 2)))],
    ['unreadable coordinates', join(replace(mixed, atomsAt, `    abcdef    0.0000    0.0000 C   0  0  0  0`))],
    ['a shape with unreadable coordinates', join(replace(pure, atomsAt, `    abcdef    0.0000    0.0000 R#  0  0  0  0`))],
    ['more bond rows than the counts line says', join(v2(['C', 'N', 'O', 'R#'], [[1, 2], [2, 3], [3, 4]], { counts: [4, 2], list: '3/95/1.00-1.00' }))],
    ['an expected atom row that is M  END', join(v2(['R#', 'R#'], [], { counts: [3, 0], list: '0/95/1.00-1.00 1/95/1.00-1.00' }))],
    ['an expected bond row that is M  END', join(v2(['R#', 'R#'], [[1, 2]], { counts: [2, 2], list: '0/95/1.00-1.00 1/95/1.00-1.00' }))],
    ['an expected atom row that is a data block', join(['', '', '', '  3  0  0  0  0  0  0  0  0  0999 V2000', atomRow(0, 'R#'), atomRow(1, 'R#'),
      '> <PolymersList>', '0/95/1.00-1.00 1/95/1.00-1.00', 'M  END', '$$$$'])],
    ['an expected atom row that is a property line', join(['', '', '', '  3  0  0  0  0  0  0  0  0  0999 V2000', atomRow(0, 'C'), atomRow(1, 'N'),
      'M  CHG  1   2   1', 'M  END', '$$$$'])],
  ])('%s is damaged', (_n, text) => {
    expect(damaged(text)).not.toEqual([]);
  });
});

describe('R-C4: V3000 tables that are incomplete or malformed', () => {
  it.each([
    ['a bond to a missing atom', v3(v3Atoms, ['1 1 1 2', '2 1 2 9'])],
    ['an unreadable bond type', v3(v3Atoms, ['1 1 1 2', '2 x 2 3'])],
    ['a bond row without atoms', v3(v3Atoms, ['1 1 1 2', '2 1'])],
    ['unreadable coordinates', v3(['1 C abc 0 0 0', '2 N 1 0 0 0', '3 R# 2 0 0 0'], v3Bonds)],
    ['a shape with unreadable coordinates', v3(['1 C 0 0 0 0', '2 N 1 0 0 0', '3 R# x 0 0 0'], v3Bonds)],
    ['more atoms in COUNTS than rows', v3(v3Atoms, v3Bonds, { counts: '4 2 0 0 0' })],
    ['more bonds in COUNTS than rows', v3(v3Atoms, v3Bonds, { counts: '3 3 0 0 0' })],
    ['fewer atoms in COUNTS than rows', v3(v3Atoms, v3Bonds, { counts: '2 2 0 0 0' })],
    ['a file cut off inside the atom block', join(['', '', '', '  0  0  0  0  0  0  0  0  0  0  0 V3000', 'M  V30 BEGIN CTAB',
      'M  V30 COUNTS 3 2 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 N 1 0 0 0'])],
    ['a file cut off inside the bond block', join(['', '', '', '  0  0  0  0  0  0  0  0  0  0  0 V3000', 'M  V30 BEGIN CTAB',
      'M  V30 COUNTS 3 2 0 0 0', 'M  V30 BEGIN ATOM', ...v3Atoms.map((r) => `M  V30 ${r}`), 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', 'M  V30 1 1 1 2'])],
  ])('%s is damaged', (_n, text) => {
    expect(damaged(text)).not.toEqual([]);
  });
});

describe('guards: complete files still open as before', () => {
  const fixtures = readdirSync('tests/fixtures').filter((f) => f.endsWith('.mol'));

  it.each(fixtures)('fixture %s is not damaged', (name) => {
    expect(damaged(readFileSync(`tests/fixtures/${name}`, 'utf8'))).toEqual([]);
  });

  it.each([['empty', ''], ['white space only', '   \n \n']])('%s input is a valid new drawing', (_n, text) => {
    const r = read(text);
    expect(damaged(text)).toEqual([]);
    expect(r.doc).toEqual(EMPTY_DOC);
    expect(r.unsupported).toEqual([]);
  });

  it.each([
    ['shapes only', pure], ['shapes and a molecule', mixed],
  ])('a complete V2000 file with %s is not damaged and keeps every atom', (_n, lines) => {
    const r = read(join(lines));
    expect(damaged(join(lines))).toEqual([]);
    expect(r.unsupported).toEqual([]);
  });

  it('a complete shape-only file without M  END still opens', () => {
    const text = join(v2(['R#', 'R#'], [[1, 2]], { end: false, list: '0/95/1.00-1.00 1/95/1.00-1.00' }));
    expect(damaged(text)).toEqual([]);
    expect(read(text).doc.templates).toHaveLength(2);
  });

  it.each([[2], [3], [4]])('a %i-line header is read', (lines) => {
    const text = join([...Array(lines).fill(''), ...pure.slice(3)]);
    expect(damaged(text)).toEqual([]);
    expect(read(text).doc.templates).toHaveLength(3);
  });

  it('a complete V3000 file is not damaged', () => {
    const text = v3(v3Atoms, v3Bonds);
    expect(damaged(text)).toEqual([]);
    expect(read(text).unsupported).toEqual([]);
  });

  it('property, alias and old list lines after the bonds are not mistaken for left-over rows', () => {
    const text = join(['', '', '', '  3  1  0  0  0  0  0  0  0  0999 V2000', atomRow(0, 'C'), atomRow(1, 'N'), atomRow(2, 'R#'),
      bondRow(1, 2), 'M  CHG  1   2   1', '> <PolymersList>', '2/95/1.00-1.00', 'M  ISO  1   1  13', 'A    1', 'Me', 'M  END', '$$$$']);
    expect(damaged(text)).toEqual([]);
  });
});

describe('the Open dialog (Open as new, Add to canvas) refuses a damaged file', () => {
  it.each([
    ['an unreadable file', 'hello world'],
    ['a truncated shape-only file', join(pure.slice(0, 6))],
    ['a mixed file with a bond row missing', join(without(mixed, 8))],
  ])('%s gives an error that says it could not be read completely', (_n, text) => {
    const r = parseAny(text, catalog);
    expect(r).toHaveProperty('error');
    expect('error' in r && r.error).toMatch(/could not be read completely/i);
  });
});

describe('setMolecule keeps a damaged file unchanged', () => {
  let api: SurfaceEditorApi;
  let doc: Doc;
  let notice: string | null;

  beforeEach(() => {
    vi.stubGlobal('window', { parent: { postMessage: () => {} } });
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 404 }));
    vi.stubGlobal('__SSC_VERSION__', { version: '0.0.0', channel: 'development', buildDate: 'test', buildTime: 'test' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    doc = EMPTY_DOC; notice = null;
    installEmbedApi(() => doc, () => {}, catalog, { reset: (d) => { doc = d; }, protect: (m) => { notice = m; } });
    api = (globalThis as unknown as { window: { surfaceEditor: SurfaceEditorApi } }).window.surfaceEditor;
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each([
    ['unreadable text', 'hello world'],
    ['a counts line without numbers', '\n\n\n         0  0  0  0  0  0  0  0999 V2000\nM  END\n'],
    ['a truncated shape-only file', join(pure.slice(0, 6))],
    ['a mixed file with a bond row missing', join(without(mixed, 8))],
    ['a V3000 bond to a missing atom', v3(v3Atoms, ['1 1 1 2', '2 1 2 9'])],
  ])('%s: getMolfile returns it unchanged, getSVG is empty and the user is told why', async (_n, text) => {
    await api.setMolecule(text);
    expect(api.getMolfile()).toBe(text);
    expect(await api.getSVG()).toBe('');
    expect(api.isEmpty()).toBe(false);
    expect(notice).toMatch(/could not be read completely/i);
  });

  it('loading a complete file afterwards lifts the protection', async () => {
    await api.setMolecule('hello world');
    await api.setMolecule(join(mixed));
    expect(notice).toBeNull();
    expect(api.getMolfile()).not.toBe('hello world');
    expect(api.getMolfile()).toContain('> <PolymersList>');
  });

  it('loading an empty drawing afterwards lifts the protection', async () => {
    await api.setMolecule(join(without(mixed, 8)));
    await api.setMolecule('');
    expect(notice).toBeNull();
    expect(api.isEmpty()).toBe(true);
  });
});
