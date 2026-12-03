import { bondPrimitives } from '../geometry/bondShapes';
import type { Prim } from '../geometry/bondShapes';
import { bondDrawSegment, externalBondCounts, externalBondOrders } from '../geometry/geometry';
import { atomLabelParts, moleculeDrawing, queryDrawing } from '../geometry/moleculeDrawing';
import { SGROUP_TEXT_SCALE, sgroupDrawings } from '../geometry/sgroupDrawing';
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

/** `extra` is appended to the element's attributes (e.g. ` data-mbond="3"`). */
function primSvg(p: Prim, extra = ''): string {
  const stroke = 'stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  const pt = (v: Vec) => `${num(v[0] * U)},${num(-v[1] * U)}`;
  switch (p.kind) {
    case 'line': {
      const dash = p.dash ? ` stroke-dasharray="${p.dash.map((d) => num(d * U)).join(' ')}"` : '';
      return `<line x1="${num(p.a[0] * U)}" y1="${num(-p.a[1] * U)}" x2="${num(p.b[0] * U)}" y2="${num(-p.b[1] * U)}" fill="none" ${stroke}${dash}${extra}/>`;
    }
    case 'polygon': return `<polygon points="${p.pts.map(pt).join(' ')}" fill="#000000" ${stroke}${extra}/>`;
    case 'polyline': return `<polyline points="${p.pts.map(pt).join(' ')}" fill="none" ${stroke}${extra}/>`;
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

  // Locked molecules, drawn exactly as the canvas draws them (MoleculeView). data-atom / data-mbond carry the
  // 0-based file index (src) of the atom / bond; atoms and bonds merged in have no src and get no attribute.
  const molecules: string[] = [];
  const noImplicitH = queryDrawing(doc.molecules);
  for (const m of doc.molecules ?? []) {
    const { prims, labels: atomLabels, primBonds } = moleculeDrawing(m, doc.source?.version ?? 2000, externalBondOrders(doc, m), noImplicitH, externalBondCounts(doc, m));
    const bondSrc = new Map(m.bonds.map((b) => [b.id, b.src]));
    prims.forEach((p, i) => {
      const src = bondSrc.get(primBonds[i]);
      molecules.push(primSvg(p, src === undefined ? '' : ` data-mbond="${src}"`));
      for (const v of p.kind === 'line' ? [p.a, p.b] : p.pts) grow(v[0] * U, -v[1] * U);
    });
    const atomSrc = new Map(m.atoms.map((a) => [a.id, a.src]));
    for (const l of atomLabels) {
      const x = l.at[0] * U; const y = -l.at[1] * U;
      const half = (((l.mass ?? '') + l.text + (l.radical ?? '') + l.charge).length * FONT * 0.6) / 2;
      grow(x - half, y - FONT / 2); grow(x + half, y + FONT / 2);
      const src = atomSrc.get(l.atom);
      const body = atomLabelParts(l).map((p) => (p.small || p.dy
        ? `<tspan${p.small ? ' font-size="70%"' : ''}${p.dy ? ` dy="${p.dy}"` : ''}>${esc(p.text)}</tspan>`
        : esc(p.text))).join('');
      molecules.push(`<text x="${num(x)}" y="${num(y)}" font-family="Arial" font-size="${FONT}px" text-anchor="middle" dominant-baseline="central"`
        + `${src === undefined ? '' : ` data-atom="${src}"`}>${body}</text>`);
    }
  }

  // S-group brackets, labels and data, drawn as the canvas draws them (SGroupView).
  for (const d of sgroupDrawings(doc)) {
    for (const pts of d.brackets) {
      molecules.push(primSvg({ kind: 'polyline', pts }, ' data-sgroup-bracket=""'));
      for (const v of pts) grow(v[0] * U, -v[1] * U);
    }
    for (const t of d.texts) {
      const x = t.at[0] * U; const y = -t.at[1] * U; const size = FONT * SGROUP_TEXT_SCALE;
      grow(x, y - size / 2); grow(x + t.text.length * size * 0.6, y + size / 2);
      molecules.push(`<text data-sgroup-text="${t.kind}" x="${num(x)}" y="${num(y)}" font-family="Arial" font-size="${num(size)}px" dominant-baseline="central" fill="#000000">${esc(t.text)}</text>`);
    }
  }

  // Each template picture is stored once per size in <defs> and placed with <use>. Only a move: a scaled <use>
  // would draw the picture blurred in some browsers.
  const shapes: string[] = [];
  const pictures = new Map<string, string>();
  const defs: string[] = [];
  for (const n of doc.templates) {
    const x = (n.x - n.w / 2) * U; const y = -(n.y + n.h / 2) * U; const w = n.w * U; const h = n.h * U;
    grow(x, y); grow(x + w, y + h);
    const text = svgText.get(n.templateId);
    if (text === undefined) {
      shapes.push(`<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="none" stroke="#000000" stroke-width="1"/>`);
      continue;
    }
    const key = `${n.templateId} ${num(w)} ${num(h)}`;
    let id = pictures.get(key);
    if (id === undefined) {
      id = `${prefix}shape-${pictures.size + 1}`;
      pictures.set(key, id);
      defs.push(`<image id="${id}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="none" xlink:href="data:image/svg+xml;base64,${toBase64Utf8(prefixIds(text, prefix))}"/>`);
    }
    shapes.push(`<use x="${num(x)}" y="${num(y)}" xlink:href="#${id}"/>`);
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
    + `${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<g transform="translate(${num(tx)},${num(ty)})"><title>epam-ketcher-ssc</title>${bonds.join('')}${molecules.join('')}${shapes.join('')}${labels.join('')}</g></svg>`;
}
