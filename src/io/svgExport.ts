import { bondPrimitives } from '../geometry/bondShapes';
import type { Prim } from '../geometry/bondShapes';
import { bondDrawSegment } from '../geometry/geometry';
import type { Doc, Vec } from '../model/types';
import { labelSvgParts } from './labelSvg';

const U = 40; // px per Ketcher unit
const PAD = 10;
const FONT = 13;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n: number) => String(Math.round(n * 1000) / 1000);

export function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function randomPrefix(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += Math.floor(Math.random() * 36).toString(36);
  return `ssc-${s}-`;
}

/** Prefix every id and the references to it so several pictures can share one page. */
export function prefixIds(svg: string, prefix: string): string {
  return svg
    .replace(/\sdata-testid="[^"]*"/g, '')
    .replace(/(\sid=")([^"]*")/g, `$1${prefix}$2`)
    .replace(/url\(\s*(['"]?)#([^)'"]+)\1\s*\)/g, (_m, q: string, id: string) => `url(${q}#${prefix}${id}${q})`)
    .replace(/((?:xlink:)?href=")#([^"]*")/g, `$1#${prefix}$2`);
}

function primSvg(p: Prim): string {
  const stroke = 'stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  const pt = (v: Vec) => `${num(v[0] * U)},${num(-v[1] * U)}`;
  switch (p.kind) {
    case 'line': {
      const dash = p.dash ? ` stroke-dasharray="${p.dash.map((d) => num(d * U)).join(' ')}"` : '';
      return `<line x1="${num(p.a[0] * U)}" y1="${num(-p.a[1] * U)}" x2="${num(p.b[0] * U)}" y2="${num(-p.b[1] * U)}" fill="none" ${stroke}${dash}/>`;
    }
    case 'polygon': return `<polygon points="${p.pts.map(pt).join(' ')}" fill="#000000" ${stroke}/>`;
    case 'polyline': return `<polyline points="${p.pts.map(pt).join(' ')}" fill="none" ${stroke}/>`;
  }
}

export function exportSvg(doc: Doc, svgText: Map<number, string>, opts: { idPrefix?: string } = {}): string {
  const prefix = opts.idPrefix ?? randomPrefix();
  // Bounding box in px (y already flipped).
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  const grow = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };

  const bonds: string[] = [];
  for (const b of doc.bonds) {
    const seg = bondDrawSegment(doc, b);
    if (!seg) continue;
    for (const p of bondPrimitives(b.type, seg[0], seg[1])) {
      bonds.push(primSvg(p));
      const pts = p.kind === 'line' ? [p.a, p.b] : p.pts;
      for (const v of pts) grow(v[0] * U, -v[1] * U);
    }
  }

  const shapes: string[] = [];
  for (const n of doc.templates) {
    const x = (n.x - n.w / 2) * U; const y = -(n.y + n.h / 2) * U; const w = n.w * U; const h = n.h * U;
    grow(x, y); grow(x + w, y + h);
    const text = svgText.get(n.templateId);
    shapes.push(text === undefined
      ? `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="none" stroke="#000000" stroke-width="1"/>`
      : `<image x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="none" xlink:href="data:image/svg+xml;base64,${toBase64Utf8(prefixIds(text, prefix))}"/>`);
  }

  const labels: string[] = [];
  for (const l of doc.labels) {
    const n = doc.templates.find((t) => t.id === l.node);
    if (!n) continue;
    const x = (n.x + l.offset[0]) * U; const y = -(n.y + l.offset[1]) * U;
    const chars = l.runs.reduce((a, r) => a + r.text.length, 0);
    grow(x, y - FONT / 2); grow(x + chars * FONT * 0.6, y + FONT / 2);
    const tspans = labelSvgParts(l.runs).map((p) => {
      const attrs = Object.entries(p.attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
      return `<tspan${attrs}>${esc(p.text)}</tspan>`;
    }).join('');
    labels.push(`<text x="${num(x)}" y="${num(y)}" font-family="Arial" font-size="${FONT}px" dominant-baseline="central" fill="#000000" xml:space="preserve">${tspans}</text>`);
  }

  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; }
  const width = Math.ceil(x1 - x0 + 2 * PAD); const height = Math.ceil(y1 - y0 + 2 * PAD);
  const tx = PAD - x0; const ty = PAD - y0;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<g transform="translate(${num(tx)},${num(ty)})"><title>epam-ketcher-ssc</title>${bonds.join('')}${shapes.join('')}${labels.join('')}</g></svg>`;
}
