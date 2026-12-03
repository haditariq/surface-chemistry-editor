import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { readMolfile } from '../../src/io/molfileReader';
import { writeMolfile } from '../../src/io/molfileWriter';
import { MergeConflictError, mergeDocs } from '../../src/model/merge';
import { reduce } from '../../src/model/reducer';
import type { Bond, Doc } from '../../src/model/types';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const read = (text: string) => {
  const n: Record<string, number> = {};
  return readMolfile(text, catalog, (p) => `${p}${(n[p] = (n[p] ?? 0) + 1)}`);
};

interface A { el: string; mass?: number; code?: number; parity?: number }
/** V2000 file; atom k sits at x = k. Bonds are [a, b, type, stereo], 1-based. `tail` follows M  END. */
function mol(atoms: A[], bonds: number[][], o: { chiral?: number; props?: string[]; tail?: string } = {}): string {
  const p = (n: number, w = 3) => String(n).padStart(w);
  return ['', '  test', '', `${p(atoms.length)}${p(bonds.length)}  0  0${p(o.chiral ?? 0)}  0  0  0  0  0999 V2000`,
    ...atoms.map((a, k) => `${k.toFixed(4).padStart(10)}    0.0000    0.0000 ${a.el.padEnd(3)}${p(a.mass ?? 0, 2)}${p(a.code ?? 0)}${p(a.parity ?? 0)}${'  0'.repeat(9)}`),
    ...bonds.map(([a, b, t = 1, s = 0]) => `${p(a)}${p(b)}${p(t)}${p(s)}`),
    ...(o.props ?? []), 'M  END', ...(o.tail ?? '').split('\n').filter(Boolean), '$$$$', ''].join('\n');
}
const list = (entries: string) => `> <PolymersList>\n${entries}`;
const C = { el: 'C' }; const N = { el: 'N' }; const O = { el: 'O' }; const R = { el: 'R#' }; const Q = { el: 'Q' };

/** Element (or template id) of every written atom, read straight from the text, without the editor's reader. */
function written(out: string) {
  const L = out.split('\n');
  const v3 = L[3].includes('V3000');
  const poly = new Map(L[L.indexOf('> <PolymersList>') + 1].split(' ').map((e) => [Number(e.split('/')[0]), `s${e.split('/')[1]}`]));
  const na = Number(L[3].slice(0, 3)); const nb = Number(L[3].slice(3, 6));
  const section = (s: string) => L.slice(L.indexOf(`M  V30 BEGIN ${s}`) + 1, L.indexOf(`M  V30 END ${s}`)).map((l) => l.slice(7).split(' '));
  const atoms = (v3 ? section('ATOM').map((f) => f[1]) : L.slice(4, 4 + na).map((l) => l.slice(31, 34).trim())).map((el, i) => poly.get(i) ?? el);
  const bonds = v3 ? section('BOND').map((f) => [Number(f[2]), Number(f[3])])
    : L.slice(4 + na, 4 + na + nb).map((l) => [Number(l.slice(0, 3)), Number(l.slice(3, 6))]);
  return { atoms, bonds: bonds.map(([a, b]) => `${atoms[a - 1]}-${atoms[b - 1]}`), pairs: bonds };
}
/** True if the atoms of every connected component are consecutive: the order Indigo gives them in Ketcher. */
function grouped(out: string): boolean {
  const { atoms, pairs } = written(out);
  const comp = atoms.map((_, i) => i);
  for (let r = 0; r < atoms.length; r++) for (const [a, b] of pairs) comp[a - 1] = comp[b - 1] = Math.min(comp[a - 1], comp[b - 1]);
  const runs = comp.filter((x, i) => x !== comp[i - 1]);
  return new Set(runs).size === runs.length;
}

describe('atom order: connected atoms are written together (Ketcher regroups them on open)', () => {
  const bond = (from: string, to: string, type: Bond['type'] = 'single'): Bond => ({ id: `b-${from}-${to}`, type, from: { node: from, anchor: [0, 0] }, to: { node: to, anchor: [0, 0] } });
  const shape = (id: string, templateId: number) => ({ id, templateId, x: 0, y: 0, w: 2, h: 1 });

  it.each(['single', 'double', 'dative', 'hydrogen'] as const)('a new shape with a %s bond to an atom goes next to its molecule', (type) => {
    const { doc } = read(readFileSync('tests/fixtures/mixed_hetero_v2000.mol', 'utf8'));
    const atom = doc.molecules![0].atoms[0];
    const out = writeMolfile({ ...doc, templates: [...doc.templates, shape('new', 2)], bonds: [...doc.bonds, bond('new', atom.id, type)] });
    expect(grouped(out)).toBe(true);
    expect(written(out).bonds).toContain('s2-C');
    expect(written(out).atoms.slice(-2)).toEqual(['s2', 's54']); // the unconnected shape now comes last
    expect(out).toContain('M  CHG  1  10   1'); // still the N
    expect(written(out).atoms[9]).toBe('N');
  });
  it('interleaved shapes in a pure-surface drawing (V2000 and V3000), with their labels and anchors', () => {
    const base: Doc = { templates: [shape('a', 2), shape('b', 61), shape('c', 93)], bonds: [],
      labels: [{ id: 'lb', node: 'b', offset: [1, 0], runs: [{ text: 'B' }] }, { id: 'lc', node: 'c', offset: [1, 0], runs: [{ text: 'C' }] }] };
    for (const type of ['single', 'dative'] as const) {
      const ac = { ...bond('a', 'c', type), from: { node: 'a', anchor: [0.5, 0.25] as [number, number] } };
      const out = writeMolfile({ ...base, bonds: [ac] });
      expect(written(out).atoms).toEqual(['s2', 's93', 's61']);
      expect(written(out).bonds).toEqual(['s2-s93']);
      expect(out).toMatch(/\n1#[^#]+#t_93_1#.*"text":"C"/);
      expect(out).toMatch(/\n2#[^#]+#t_61_2#.*"text":"B"/);
      const again = read(out).doc;
      expect(again.labels.map((l) => [again.templates.find((t) => t.id === l.node)!.templateId, l.runs[0].text])).toEqual([[93, 'C'], [61, 'B']]);
      expect(again.bonds[0].from.anchor).toEqual([0.5, 0.25]);
      expect(writeMolfile(again)).toContain('0/2/1.00-2.00 1/93/1.00-2.00 2/61/1.00-2.00');
    }
  });
  it('keeps the file order when the components are already together', () => {
    const doc: Doc = { templates: [shape('a', 2), shape('b', 61), shape('c', 93)], bonds: [bond('c', 'b')], labels: [] };
    expect(written(writeMolfile(doc)).atoms).toEqual(['s2', 's61', 's93']);
  });
  it('a V3000 mixed file is grouped too', () => {
    const { doc } = read(readFileSync('tests/fixtures/mixed_atoms_v3000.mol', 'utf8'));
    const free = shape('free', 61);
    const out = writeMolfile({ ...doc, templates: [...doc.templates, free, shape('new', 2)], bonds: [...doc.bonds, bond('new', doc.molecules![0].atoms[3].id)] });
    expect(grouped(out)).toBe(true);
    expect(written(out).bonds).toContain('s2-C');
  });
});

describe('N1: merging files with different chiral flags', () => {
  const plain = (chiral = 0) => read(mol([C, O], [[1, 2]], { chiral })).doc;
  const wedged = (chiral: number) => read(mol([C, N, O], [[1, 2, 1, 1], [1, 3]], { chiral })).doc;
  it('writes 1 when the flag-0 side has no stereo, in either order', () => {
    for (const d of [mergeDocs(plain(), wedged(1)), mergeDocs(wedged(1), plain())]) {
      expect(d.source!.chiral).toBe(1);
      expect(writeMolfile(d).split('\n')[3].slice(12, 15)).toBe('  1');
    }
  });
  it('refuses when the flag-0 side has a wedge, in either order', () => {
    expect(() => mergeDocs(wedged(1), wedged(0))).toThrow(MergeConflictError);
    expect(() => mergeDocs(wedged(0), wedged(1))).toThrow(/stereo/);
  });
  it('a parity value or a wedged shape bond counts as stereo; an either-double bond does not', () => {
    expect(() => mergeDocs(wedged(1), read(mol([{ el: 'C', parity: 1 }, O], [[1, 2]])).doc)).toThrow(MergeConflictError);
    expect(() => mergeDocs(wedged(1), read(mol([C, R], [[1, 2, 1, 1]], { tail: list('1/2/1.00-2.00') })).doc)).toThrow(MergeConflictError);
    expect(mergeDocs(wedged(1), read(mol([C, C], [[1, 2, 2, 3]])).doc).source!.chiral).toBe(1);
  });
  it('equal flags merge, and a doc without molecules takes the other flag', () => {
    expect(mergeDocs(wedged(1), wedged(1)).source!.chiral).toBe(1);
    expect(mergeDocs(wedged(0), wedged(0)).source!.chiral).toBe(0);
    expect(mergeDocs({ templates: [], bonds: [], labels: [] }, wedged(1)).source!.chiral).toBe(1);
  });
  it('V3000: a CFG bond or atom parity counts as stereo', () => {
    const v3 = (flag: number, atom = '', b = '') => read(['', '  t', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS 2 1 0 0 ${flag}`,
      'M  V30 BEGIN ATOM', `M  V30 1 C 0 0 0 0${atom}`, 'M  V30 2 N 1 0 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND', `M  V30 1 1 1 2${b}`, 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n')).doc;
    expect(mergeDocs(v3(1, '', ' CFG=1'), v3(0)).source!.chiral).toBe(1);
    expect(() => mergeDocs(v3(1), v3(0, '', ' CFG=3'))).toThrow(MergeConflictError);
    expect(() => mergeDocs(v3(1), v3(0, ' CFG=1'))).toThrow(MergeConflictError);
  });
});

describe('N2: property lines that hide atom columns', () => {
  const REASON = 'atom columns hidden by M  CHG/RAD/ISO';
  const two = (a: A, b: A, props: string[]) => mol([a, b, R], [[2, 3]], { props, tail: list('2/2/1.00-2.00') });
  it.each([
    ['RAD and a charge column', two(C, { el: 'O', code: 5 }, ['M  RAD  1   1   2'])],
    ['CHG and a radical column', two(N, { el: 'C', code: 4 }, ['M  CHG  1   1   1'])],
    ['RAD and a radical column on another atom', two(N, { el: 'C', code: 4 }, ['M  RAD  1   1   2'])],
    ['ISO and a mass difference', two(C, { el: 'N', mass: 1 }, ['M  ISO  1   1  13'])],
    ['RAD only on a shape and a charge column', two(C, { el: 'O', code: 5 }, ['M  RAD  1   3   2'])],
    ['CHG only on a shape and a radical column', two(C, { el: 'C', code: 4 }, ['M  CHG  1   3   1'])],
    ['ISO only on a shape and a mass difference', two(C, { el: 'N', mass: -1 }, ['M  ISO  1   3  13'])],
    ['an empty RAD line and a charge column', two(C, { el: 'O', code: 5 }, ['M  RAD  0'])],
  ])('protects %s', (_n, text) => { expect(read(text).unsupported).toEqual([REASON]); });
  it.each([
    ['columns without property lines', two({ el: 'C', code: 4, mass: 1 }, { el: 'O', code: 5 }, [])],
    ['CHG and charge columns (the line wins)', two(N, { el: 'O', code: 5 }, ['M  CHG  1   1   1'])],
    ['an atom whose own entries cover its columns', two({ el: 'C', code: 4, mass: 1 }, O, ['M  RAD  1   1   2', 'M  ISO  1   1  13'])],
  ])('opens %s', (_n, text) => { expect(read(text).unsupported).toEqual([]); });

  const one = (a: A, props: string[] = []) => read(mol([a, C], [[1, 2]], { props })).doc;
  it.each([
    ['RAD with a charge column', () => one(C, ['M  RAD  1   1   2']), () => one({ el: 'O', code: 5 })],
    ['CHG with a radical column', () => one(N, ['M  CHG  1   1   1']), () => one({ el: 'C', code: 4 })],
    ['ISO with a mass difference', () => one(C, ['M  ISO  1   1  13']), () => one({ el: 'N', mass: 1 })],
  ])('refuses to merge %s, in either order', (_n, a, b) => {
    expect(() => mergeDocs(a(), b())).toThrow(MergeConflictError);
    expect(() => mergeDocs(b(), a())).toThrow(/charge, radical or isotope/);
  });
  it('a column charge stays written after the CHG molecule is deleted and only RAD is left', () => {
    const chg = one(N, ['M  CHG  1   1   1']);
    const all = mergeDocs(mergeDocs(chg, one({ el: 'O', code: 5 })), one({ el: 'C' }, ['M  RAD  1   1   2']));
    const left = reduce(all, { type: 'deleteItems', templates: [], bonds: [], labels: [], molecules: [all.molecules![0].id] });
    const out = writeMolfile({ ...left, templates: [{ id: 's', templateId: 2, x: 9, y: 0, w: 2, h: 1 }] });
    // Merged atoms have no file position, so the shape comes first.
    expect(written(out).atoms).toEqual(['s2', 'O', 'C', 'C', 'C']);
    expect(out).toContain('M  CHG  1   2  -1');
    expect(out).toContain('M  RAD  1   4   2');
    expect(read(out).unsupported).toEqual([]);
  });
});

describe('N3: a PolymersList that does not match the placeholders of a mixed file', () => {
  const REASON = 'PolymersList that does not match the atoms';
  const cqc = (entries: string, props: string[] = [], mid: A = Q) => mol([C, mid, C, R], [[1, 2], [2, 3], [3, 4]], { props, tail: list(entries) });
  it.each([
    ['A: one entry fits, one is paired by order with Q', cqc('3/95/1.00-1.00 9/2/1.00-2.00')],
    ['C: the same with a real R-group site', cqc('3/95/1.00-1.00 9/2/1.00-2.00', ['M  RGP  1   2   1'], R)],
    ['B: the only entry is paired by order with Q', mol([C, Q, C], [[1, 2], [2, 3]], { tail: list('9/95/1.00-1.00') })],
    ['a leftover entry', mol([C, R], [[1, 2]], { tail: list('1/2/1.00-2.00 7/61/1.00-1.00') })],
    ['an old list that names other atoms', mol([C, Q, C], [[1, 2], [2, 3]], { tail: list('0 1s') })],
    ['an old list with a wrong number', mol([C, R], [[1, 2]], { tail: list('0') })],
  ])('protects %s', (_n, text) => { expect(read(text).unsupported).toContain(REASON); });
  it.each([
    ['0 / 1s style atom numbers', mol([R, C, R], [[1, 2], [2, 3]], { tail: list('0 2s') }), [95, 96]],
    ['a single old entry', mol([R, C], [[1, 2]], { tail: list('0') }), [95]],
  ])('opens an old list that names its atoms: %s', (_n, text, ids) => {
    const r = read(text);
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates.map((t) => t.templateId)).toEqual(ids);
  });
  it('pure-surface files keep pairing by order', () => {
    const r = read(mol([R, R], [[1, 2]], { tail: list('0/2/1.00-2.00 7/61/1.00-1.00') }));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates.map((t) => t.templateId)).toEqual([2, 61]);
  });
});

describe('N4: several structures in one file, or no M  END', () => {
  it('protects a mixed file followed by another structure or other text', () => {
    const first = mol([C, O], [[1, 2]]);
    expect(read(first + mol([N, C], [[1, 2]], { props: ['M  CHG  1   1   1'] })).unsupported).toEqual(['several structures in one file']);
    expect(read(`${first}note\n`).unsupported).toEqual(['several structures in one file']);
  });
  it('never uses the blocks of another structure', () => {
    // Q is not bonded, so only an entry could make it a shape (bonded to C it would be a locked atom).
    const r = read(mol([C, Q, C], [[1, 3]]) + mol([C, R], [[1, 2]], { tail: list('1/95/1.00-1.00') }));
    expect(r.unsupported).toEqual(['several structures in one file', 'atom Q']);
    const noEnd = mol([C, N], [[1, 2]]).replace('M  END\n', '') + mol([C], [], { props: ['M  CHG  1   1   1'] });
    expect(read(noEnd).unsupported).toEqual(['several structures in one file', 'no M  END']);
    expect(read(noEnd).doc.molecules![0].atoms.map((a) => a.charge)).toEqual([0, 0]);
  });
  it('a pure-surface file reads only its first structure, with a warning', () => {
    const r = read(mol([R], []) + mol([R, R], [], { tail: list('0/61/1.00-1.00 1/2/1.00-2.00') }));
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates.map((t) => t.templateId)).toEqual([95]);
    expect(r.warnings).toContain('Only the first structure in the file was read');
  });
  it('a pure-surface file may still have its blocks after $$$$ (older Chemotion files)', () => {
    const r = read(`${mol([R], [])}${list('0/61/1.00-1.00')}\n`);
    expect(r.unsupported).toEqual([]);
    expect(r.doc.templates.map((t) => t.templateId)).toEqual([61]);
  });
  it('blank lines or a second $$$$ after the first are fine', () => {
    expect(read(`${mol([C, O], [[1, 2]])}\n$$$$\n\n`).unsupported).toEqual([]);
  });
  it('protects a mixed file without M  END, but not a pure-surface one', () => {
    const text = mol([C, N, R], [[1, 2], [2, 3]], { tail: list('2/2/1.00-2.00') }).replace('M  END\n', '');
    expect(read(text).unsupported).toEqual(['no M  END']);
    expect(read(mol([R], [], { tail: list('0/2/1.00-2.00') }).replace('M  END\n', '')).unsupported).toEqual([]);
  });
});

describe('N5: other data before M  END in a mixed file', () => {
  const before = (block: string[], a: A = N) => mol([a, C, R], [[1, 2], [2, 3]], { props: [...block], tail: list('2/2/1.00-2.00') });
  it.each([
    ['A: a note', ['> <NOTE>', 'keep me']],
    ['B: a note that looks like a charge line', ['> <NOTE>', 'M  CHG comment']],
    ['C: a note line that looks like an alias', ['> <NOTE>', 'A 4', 'M  CHG  1   1   1']],
    ['a header with a field number', ['>  25 <MELTING.POINT>', '80']],
  ])('protects %s', (_n, block) => { expect(read(before(block, { el: 'N', code: 3 })).unsupported).toContain('other data before M  END'); });
  it('protects V3000 files too', () => {
    const v3 = readFileSync('tests/fixtures/mixed_atoms_v3000.mol', 'utf8').replace('M  END', '> <NOTE>\nkeep me\nM  END');
    expect(read(v3).unsupported).toEqual(['other data before M  END']);
  });
  it('our own blocks before M  END, a note after it, and pure-surface files still open', () => {
    const own = mol([R, C], [[1, 2]], { props: [...list('0/2/1.00-2.00').split('\n'), '> <TextNode>', '0#abc#t_2_0#{"blocks":[{"text":"x"}]}', '> </TextNode>'] });
    expect(read(own).unsupported).toEqual([]);
    expect(read(own).doc.labels[0].runs).toEqual([{ text: 'x' }]);
    expect(read(mol([C, O], [[1, 2]], { tail: '> <NOTE>\nkeep me' })).unsupported).toEqual([]);
    expect(read(mol([R], [], { props: ['> <NOTE>', 'x'], tail: list('0/2/1.00-2.00') })).unsupported).toEqual([]);
  });
});
