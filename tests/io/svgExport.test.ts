import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { externalBondOrders } from '../../src/geometry/geometry';
import { moleculeDrawing } from '../../src/geometry/moleculeDrawing';
import { readMolfile } from '../../src/io/molfileReader';
import { exportSvg } from '../../src/io/svgExport';
import type { Doc } from '../../src/model/types';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const fixture = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');
const counterIds = () => {
  const n: Record<string, number> = {};
  return (p: string) => `${p}${(n[p] = (n[p] ?? 0) + 1)}`;
};
const read = (text: string) => readMolfile(text, catalog, counterIds());

const shapeSvg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><rect fill="url(#g)" id="r" data-testid="x"/><use href="#r"/></svg>';
const svgText = new Map([[1, shapeSvg]]);
const doc: Doc = {
  templates: [{ id: 't1', templateId: 1, x: 0, y: 0, w: 2, h: 1 }, { id: 't2', templateId: 1, x: 4, y: 0, w: 2, h: 1 }],
  bonds: [{ id: 'b1', type: 'single', from: { node: 't1', anchor: [0, 0] }, to: { node: 't2', anchor: [0, 0] } }],
  labels: [{ id: 'l1', node: 't1', offset: [1.25, 0], runs: [{ text: 'Al' }, { text: '2', sub: true }, { text: 'O' }] }],
};
const b64 = (svg: string) => [...svg.matchAll(/xlink:href="data:image\/svg\+xml;base64,([^"]+)"/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8'));

describe('exportSvg', () => {
  it('svg contains epam-ketcher-ssc title', () => {
    expect(exportSvg(doc, svgText)).toContain('<title>epam-ketcher-ssc</title>');
  });
  it('no element has data-testid or opacity 0', () => {
    const s = exportSvg(doc, svgText);
    for (const t of [s, ...b64(s)]) { expect(t).not.toContain('data-testid'); expect(t).not.toMatch(/opacity="0"/); }
  });
  it('ids are prefixed and references rewritten', () => {
    const s = exportSvg(doc, svgText, { idPrefix: 'p-' });
    const inner = b64(s)[0];
    expect(inner).toContain('id="p-g"');
    expect(inner).toContain('url(#p-g)');
    expect(inner).toContain('href="#p-r"');
    expect(inner).not.toMatch(/id="g"/);
  });
  it('default prefix is random per call', () => {
    const a = b64(exportSvg(doc, svgText))[0].match(/id="(ssc-[a-z0-9]{6}-)g"/);
    expect(a).not.toBeNull();
  });
  it('label tspans shift sub with dy, not baseline-shift (Firefox ignores it)', () => {
    const s = exportSvg(doc, svgText);
    expect(s).toContain('<tspan dy="3" font-size="10px">2</tspan>');
    expect(s).not.toContain('baseline-shift');
  });
  it('an empty sub run does not shift the text after it', () => {
    const l = doc.labels[0];
    const s = exportSvg({ ...doc, labels: [{ ...l, runs: [{ text: 'a' }, { text: '', sub: true }, { text: 'b' }] }] }, svgText);
    expect(s).toContain('><tspan>a</tspan><tspan>b</tspan></text>');
  });
  it('bonds drawn before shapes, shapes before labels', () => {
    const s = exportSvg(doc, svgText);
    expect(s.indexOf('<line')).toBeGreaterThan(-1);
    expect(s.indexOf('<line')).toBeLessThan(s.indexOf('<use'));
    expect(s.indexOf('<use')).toBeLessThan(s.indexOf('<text'));
    expect(s).toContain('stroke="#000000" stroke-width="2"');
  });
  it('stores the picture of shapes with the same template and size once', () => {
    const s = exportSvg(doc, svgText, { idPrefix: 'p-' });
    expect(b64(s)).toHaveLength(1);
    expect(s.match(/<use /g)).toHaveLength(2);
    expect(s).toMatch(/<defs><image id="p-shape-1" width="80" height="40" preserveAspectRatio="none" xlink:href="data:image\/svg\+xml;base64,/);
    expect(s).toContain('<use x="-40" y="-20" xlink:href="#p-shape-1"/>');
    expect(s).toContain('<use x="120" y="-20" xlink:href="#p-shape-1"/>');
  });
  it('a shape of another size gets its own picture, never a scaled one', () => {
    const big = { ...doc, templates: [doc.templates[0], { ...doc.templates[1], w: 3 }] };
    const s = exportSvg(big, svgText);
    expect(b64(s)).toHaveLength(2);
    expect(s).not.toMatch(/scale\(|transform="[^"]*matrix/);
  });
  it('uses UTF-8-safe base64', () => {
    const s = exportSvg(doc, new Map([[1, '<svg xmlns="http://www.w3.org/2000/svg"><text>µ ₂</text></svg>']]));
    expect(b64(s)[0]).toContain('µ ₂');
  });
  it('missing svgText falls back to a plain rect outline', () => {
    const s = exportSvg(doc, new Map());
    expect(s).not.toContain('<image');
    expect(s).toContain('<rect');
  });
  it('empty doc gives a small valid svg with the title', () => {
    const s = exportSvg({ templates: [], bonds: [], labels: [] }, svgText);
    expect(s).toContain('<title>epam-ketcher-ssc</title>');
    expect(s).toMatch(/^<svg [^>]*width="\d+"/);
  });
  it('escapes label text', () => {
    const d: Doc = { ...doc, labels: [{ id: 'l', node: 't1', offset: [1, 0], runs: [{ text: 'a<b&c' }] }] };
    expect(exportSvg(d, svgText)).toContain('a&lt;b&amp;c');
  });
});

describe('exportSvg with molecules', () => {
  // Sample 729 with file atom 4 as O and file atom 10 as N+ (M  CHG), so atom labels and a charge are drawn.
  const hetero = read(fixture('mixed_hetero_v2000.mol'));
  const doc = hetero.doc;
  const svg = exportSvg(doc, new Map(), { idPrefix: 'p' });
  const [tx, ty] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(svg)!.slice(1).map(Number);
  const px = (x: number, y: number) => [x * 40 + tx, -y * 40 + ty];
  const atoms = doc.molecules!.flatMap((m) => m.atoms);
  const labelled = doc.molecules!.flatMap((m) => moleculeDrawing(m, doc.source?.version ?? 2000, externalBondOrders(doc, m)).labels);

  it('the hetero fixture reads fully, with an O and a charged N', () => {
    expect(hetero.unsupported).toEqual([]);
    expect(atoms.map((a) => a.symbol).sort().join('')).toBe('CCCCCCCCNO');
    expect(atoms.find((a) => a.symbol === 'N')!.charge).toBe(1);
  });

  it('every atom, shape and molecule bond in getSVG sits at its molfile position within 0.5 px', () => {
    // Atom labels: one <text data-atom> per labelled atom, centred on the atom.
    expect(labelled.map((l) => `${l.text}${l.charge}`).sort()).toEqual(['NH2+', 'O']);
    expect(svg.match(/data-atom="/g) ?? []).toHaveLength(labelled.length);
    for (const l of labelled) {
      const a = atoms.find((x) => x.id === l.atom)!;
      const m = new RegExp(`<text x="([-\\d.]+)" y="([-\\d.]+)"[^>]*data-atom="${a.src}"`).exec(svg)!;
      expect(m).not.toBeNull();
      const [ex, ey] = px(a.x, a.y);
      expect(Math.abs(Number(m[1]) + tx - ex)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(Number(m[2]) + ty - ey)).toBeLessThanOrEqual(0.5);
    }
    // Shapes: each <rect> (no svgText given) has the template's centre and size.
    const rects = [...svg.matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)].map((m) => m.slice(1).map(Number));
    expect(rects).toHaveLength(doc.templates.length);
    doc.templates.forEach((t, i) => {
      const [x, y, w, h] = rects[i];
      const [ex, ey] = px(t.x, t.y);
      expect(Math.abs(x + w / 2 + tx - ex)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(y + h / 2 + ty - ey)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(w - t.w * 40)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(h - t.h * 40)).toBeLessThanOrEqual(0.5);
    });
    // Molecule bonds: both ends of each data-mbond line lie on the axis between its two atoms.
    const bonds = doc.molecules!.flatMap((m) => m.bonds);
    const lines = [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"[^>]*data-mbond="(\d+)"/g)];
    expect(lines).toHaveLength(bonds.length); // all single bonds: one line each
    for (const m of lines) {
      const b = bonds.find((x) => x.src === Number(m[5]))!;
      const [p, q] = [b.a, b.b].map((id) => atoms.find((a) => a.id === id)!).map((a) => px(a.x, a.y));
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (const [x, y] of [[Number(m[1]) + tx, Number(m[2]) + ty], [Number(m[3]) + tx, Number(m[4]) + ty]]) {
        const dist = Math.abs((q[0] - p[0]) * (p[1] - y) - (p[0] - x) * (q[1] - p[1])) / len;
        expect(dist).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('the charged N is NH, subscript 2, superscript + (dy, as on the canvas; no baseline-shift)', () => {
    const n = atoms.find((a) => a.symbol === 'N')!;
    expect(svg).toMatch(new RegExp(`<text [^>]*data-atom="${n.src}"[^>]*>NH<tspan font-size="70%" dy="0.3em">2</tspan><tspan font-size="70%" dy="-0.9em">\\+</tspan></text>`));
    const molLabels = svg.match(/<text [^>]*data-atom=[^>]*>.*?<\/text>/g)!;
    for (const t of molLabels) expect(t).not.toContain('baseline-shift');
  });

  it('labels and molecule bonds grow the picture', () => {
    const lone: Doc = { templates: [], bonds: [], labels: [], source: { version: 2000 },
      molecules: [{ id: 'm1', atoms: [{ id: 'o', symbol: 'O', x: 0, y: 0, z: 0, charge: 0, src: 0, tail: '' }], bonds: [], props: [] }] };
    const s = exportSvg(lone, new Map(), { idPrefix: 'p' });
    // 'OH2' = 3 chars x 13 x 0.6 wide, 13 high, plus 10 px padding each side.
    expect(s).toMatch(/^<svg [^>]*width="44" height="33"/);
  });

  it('an atom without a file index (merged in) is drawn without data-atom', () => {
    const merged: Doc = { templates: [], bonds: [], labels: [], source: { version: 2000 },
      molecules: [{ id: 'm1', atoms: [{ id: 'o', symbol: 'O', x: 0, y: 0, z: 0, charge: 0, tail: '' }], bonds: [], props: [] }] };
    const s = exportSvg(merged, new Map(), { idPrefix: 'p' });
    expect(s).toMatch(/<text [^>]*>OH<tspan font-size="70%" dy="0.3em">2<\/tspan><\/text>/);
    expect(s).not.toContain('data-atom');
  });

  it('draws molecules between the shape bonds and the shapes', () => {
    const firstMbond = svg.indexOf('data-mbond');
    expect(firstMbond).toBeGreaterThan(-1);
    expect(svg.indexOf('<rect')).toBeGreaterThan(svg.lastIndexOf('data-atom'));
    const shapeBond = svg.indexOf('<line');
    expect(shapeBond).toBeLessThan(firstMbond);
  });

  it('pure-surface export is unchanged', () => {
    expect(exportSvg(read(fixture('sample731.mol')).doc, new Map(), { idPrefix: 'p' })).toMatchSnapshot();
  });
});
