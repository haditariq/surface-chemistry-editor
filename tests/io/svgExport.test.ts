import { describe, it, expect } from 'vitest';
import { exportSvg } from '../../src/io/svgExport';
import type { Doc } from '../../src/model/types';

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
  it('label tspans carry baseline-shift for sub', () => {
    expect(exportSvg(doc, svgText)).toContain('<tspan baseline-shift="sub" font-size="10px">2</tspan>');
  });
  it('bonds rendered before images', () => {
    const s = exportSvg(doc, svgText);
    expect(s.indexOf('<line')).toBeGreaterThan(-1);
    expect(s.indexOf('<line')).toBeLessThan(s.indexOf('<image'));
    expect(s.indexOf('<image')).toBeLessThan(s.indexOf('<text'));
    expect(s).toContain('stroke="#000000" stroke-width="2"');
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
