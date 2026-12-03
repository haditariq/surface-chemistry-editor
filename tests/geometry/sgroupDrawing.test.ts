import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { readMolfile } from '../../src/io/molfileReader';
import { exportSvg } from '../../src/io/svgExport';
import { sgroupDrawings } from '../../src/geometry/sgroupDrawing';
import type { SGroupDrawing } from '../../src/geometry/sgroupDrawing';
import type { Doc, Vec } from '../../src/model/types';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const REST = ' 0' + '  0'.repeat(11);
const pad = (n: number) => String(n).padStart(3);

/** The made-up chain N–S–O–N–C (atoms 1–5), as rendered with Indigo 1.49 to see what it draws. */
const ATOMS: [number, number, string][] = [[0, 0, 'N'], [1, 0, 'S'], [1.5, 0.87, 'O'], [2.5, 0.87, 'N'], [3, 0, 'C']];
const v2 = (props: string[]) => [
  '', '  test', '', `${pad(5)}${pad(4)}  0  0  0  0  0  0  0  0999 V2000`,
  ...ATOMS.map(([x, y, s]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${s.padEnd(3)}${REST}`),
  ...[[1, 2], [2, 3], [3, 4], [4, 5]].map(([a, b]) => `${pad(a)}${pad(b)}  1  0  0  0  0`),
  ...props, 'M  END', '',
].join('\n');
const v3 = (row: string) => [
  '', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 5 4 1 0 0', 'M  V30 BEGIN ATOM',
  ...ATOMS.map(([x, y, s], i) => `M  V30 ${i + 1} ${s} ${x} ${y} 0 0`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
  ...[[1, 2], [2, 3], [3, 4], [4, 5]].map(([a, b], i) => `M  V30 ${i + 1} 1 ${a} ${b}`), 'M  V30 END BOND',
  'M  V30 BEGIN SGROUP', `M  V30 ${row}`, 'M  V30 END SGROUP', 'M  V30 END CTAB', 'M  END', '',
].join('\n');
const open = (text: string): Doc => {
  const r = readMolfile(text, catalog);
  expect([r.unsupported, r.warnings]).toEqual([[], []]);
  return r.doc;
};

const head = (type: string) => [`M  STY  1   1 ${type}`, 'M  SLB  1   1   1', 'M  SAL   1  2   2   3', 'M  SBL   1  2   1   3'];
const SDI = ['M  SDI   1  4    0.5000   -0.5000    0.5000    1.5000', 'M  SDI   1  4    2.0000    1.5000    2.0000   -0.5000'];
const one = (props: string[]): SGroupDrawing => {
  const all = sgroupDrawings(open(v2(props)));
  expect(all).toHaveLength(1);
  return all[0];
};
const texts = (d: SGroupDrawing) => d.texts.map((t) => [t.kind, t.text]);
const near = (p: Vec, q: Vec, tol = 0.3) => expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThanOrEqual(tol);

describe('S-groups drawn as Indigo draws them', () => {
  it('SRU: the brackets of the file, ticks pointing inwards, the label below right and no mark for head-to-tail', () => {
    const d = one([...head('SRU'), 'M  SCN  1   1 HT ', 'M  SMT   1 n', ...SDI]);
    // A tick is 15% of the bracket (2 long), towards the group.
    expect(d.brackets).toEqual([
      [[0.8, -0.5], [0.5, -0.5], [0.5, 1.5], [0.8, 1.5]],
      [[1.7, 1.5], [2, 1.5], [2, -0.5], [1.7, -0.5]],
    ]);
    expect(texts(d)).toEqual([['sub', 'n']]);
    near(d.texts[0].at, [2, -0.5]);
  });
  it.each([['HH', 'hh'], ['EU', 'eu']])('SRU %s: a mark above right', (scn, mark) => {
    const d = one([...head('SRU'), `M  SCN  1   1 ${scn} `, 'M  SMT   1 x', ...SDI]);
    expect(texts(d)).toEqual([['sub', 'x'], ['sup', mark]]);
    near(d.texts[1].at, [2, 1.5]);
  });
  it('SRU without connectivity or label: n and eu', () => {
    expect(texts(one([...head('SRU'), ...SDI]))).toEqual([['sub', 'n'], ['sup', 'eu']]);
  });
  it('MUL: brackets and the count', () => {
    const d = one(['M  STY  1   1 MUL', 'M  SLB  1   1   1', 'M  SAL   1  2   2   3', 'M  SPA   1  1   2', 'M  SMT   1 2', ...SDI]);
    expect(d.brackets).toHaveLength(2);
    expect(texts(d)).toEqual([['sub', '2']]);
  });
  it('GEN: brackets only', () => {
    const d = one([...head('GEN'), ...SDI]);
    expect(d.brackets).toHaveLength(2);
    expect(d.texts).toEqual([]);
  });
  it('an expanded SUP: brackets and its label', () => {
    const d = one([...head('SUP'), 'M  SMT   1 Boc', 'M  SDS EXP  1   1', ...SDI]);
    expect(d.brackets).toHaveLength(2);
    expect(texts(d)).toEqual([['sub', 'Boc']]);
  });
  it('a collapsed SUP: its label only, without brackets (the atoms stay, shapes can be bonded to them)', () => {
    const d = one([...head('SUP'), 'M  SMT   1 Boc']);
    expect(d.brackets).toEqual([]);
    expect(texts(d)).toEqual([['sub', 'Boc']]);
  });
  it.each(['COP', 'MOD', 'MON', 'MER', 'CRO', 'GRA', 'ANY', 'COM', 'MIX', 'FOR'])('%s: nothing, as Indigo draws nothing', (type) => {
    expect(sgroupDrawings(open(v2([...head(type), ...SDI])))).toEqual([]);
  });
  it('without SDI the brackets go round the atoms, a quarter bond away', () => {
    const d = one([...head('GEN')]);
    const [l, r] = d.brackets;
    expect(l[1][0]).toBeCloseTo(0.75);
    expect(r[1][0]).toBeCloseTo(1.75);
    expect(Math.min(l[1][1], l[2][1])).toBeCloseTo(-0.25);
    expect(Math.max(l[1][1], l[2][1])).toBeCloseTo(1.12);
    expect(l[0][0]).toBeGreaterThan(l[1][0]); // left ticks point right
    expect(r[0][0]).toBeLessThan(r[1][0]);
  });
});

describe('data S-groups', () => {
  const dat = (extra: string[]) => one(['M  STY  1   1 DAT', 'M  SLB  1   1   1', 'M  SAL   1  2   3   2', 'M  SDT   1 Purity', ...extra]);
  it('show their data (not the field name) at an absolute position', () => {
    const d = dat(['M  SDD   1     2.0000    2.0000    DA    ALL  1       1', 'M  SED   1 96%']);
    expect(d.brackets).toEqual([]);
    expect(d.texts).toEqual([{ kind: 'data', text: '96%', at: [2, 2] }]);
  });
  it('a relative position counts from the first atom of the group', () => {
    const d = dat(['M  SDD   1     0.5000    1.0000    DR    ALL  1       1', 'M  SED   1 96%']);
    expect(d.texts[0].at[0]).toBeCloseTo(2);
    expect(d.texts[0].at[1]).toBeCloseTo(1.87);
  });
  it('without a position, just right of the first atom', () => {
    const d = dat(['M  SED   1 96%']);
    expect(d.texts[0].at[0]).toBeCloseTo(1.75);
    expect(d.texts[0].at[1]).toBeCloseTo(0.87);
  });
  it('continued data lines are joined', () => {
    expect(dat(['M  SCD   1 about', 'M  SED   1  96%']).texts[0].text).toBe('about 96%');
  });
  it('without data: nothing', () => {
    expect(sgroupDrawings(open(v2(['M  STY  1   1 DAT', 'M  SLB  1   1   1', 'M  SAL   1  1   2', 'M  SDT   1 Purity'])))).toEqual([]);
  });
});

describe('V3000 S-groups', () => {
  it('SRU with BRKXYZ, CONNECT and LABEL', () => {
    const d = sgroupDrawings(open(v3('1 SRU 1 ATOMS=(2 2 3) XBONDS=(2 1 3) BRKXYZ=(9 0.5 -0.5 0 0.5 1.5 0 0 0 0) BRKXYZ=(9 2 1.5 0 2 -0.5 0 0 0 0) CONNECT=HH LABEL=k')));
    expect(d[0].brackets).toHaveLength(2);
    expect(texts(d[0])).toEqual([['sub', 'k'], ['sup', 'hh']]);
  });
  it('MUL with MULT, an expanded SUP with ESTATE=E', () => {
    expect(texts(sgroupDrawings(open(v3('1 MUL 1 ATOMS=(2 2 3) PATOMS=(1 2) MULT=3')))[0])).toEqual([['sub', '3']]);
    const sup = sgroupDrawings(open(v3('1 SUP 1 ATOMS=(2 2 3) XBONDS=(2 1 3) LABEL=Boc ESTATE=E')))[0];
    expect(sup.brackets).toHaveLength(2);
    expect(texts(sup)).toEqual([['sub', 'Boc']]);
  });
  it('DAT with FIELDDISP and FIELDDATA', () => {
    const d = sgroupDrawings(open(v3('1 DAT 1 ATOMS=(1 2) FIELDNAME=Purity FIELDDISP="    2.0000    2.0000    DA    ALL  1       1  " FIELDDATA="96 %"')));
    expect(d[0].texts).toEqual([{ kind: 'data', text: '96 %', at: [2, 2] }]);
  });
});

describe('the SVG export', () => {
  it('draws the brackets and texts of the groups', () => {
    const svg = exportSvg(open(v2([...head('SRU'), 'M  SCN  1   1 HH ', 'M  SMT   1 n', ...SDI])), new Map());
    expect(svg.match(/data-sgroup-bracket/g)).toHaveLength(2);
    expect(svg).toMatch(/data-sgroup-text="sub"[^>]*>n</);
    expect(svg).toMatch(/data-sgroup-text="sup"[^>]*>hh</);
  });
  it('draws nothing extra for a drawing without groups', () => {
    expect(exportSvg(open(v2([])), new Map())).not.toMatch(/data-sgroup/);
  });
});
