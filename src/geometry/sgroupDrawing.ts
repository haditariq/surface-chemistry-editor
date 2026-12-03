import { sgroupAtoms } from '../model/sgroups';
import type { Doc, SGroup, Vec } from '../model/types';

/**
 * What is drawn for one S-group, in world units. Each bracket is a polyline of 4 points: tick, bracket line, tick.
 * `sub` sits below right of the right bracket (label, count), `sup` above right (connectivity), `data` at its position.
 */
export interface SGroupDrawing {
  group: string;
  brackets: Vec[][];
  texts: { kind: 'sub' | 'sup' | 'data'; text: string; at: Vec }[];
}

/** Size of S-group texts, as a share of the atom label font (Indigo draws them smaller). */
export const SGROUP_TEXT_SCALE = 0.7;

/** Group types with brackets, as Indigo 1.49 draws them. Indigo draws nothing for COP, MOD, MON, MER, CRO, GRA, etc. */
const BRACKETED = new Set(['SRU', 'MUL', 'GEN', 'SUP']);
/** Space between the atoms and brackets that are not in the file, in bond lengths. */
const PAD = 0.25;
/** A tick is this share of its bracket. */
const TICK = 0.15;
const TICK_MAX = 0.5;
/** A sub- or superscript starts this far right of the bracket end and this far below or above it. */
const TEXT_DX = 0.08;
const TEXT_DY = 0.08;
/** A data label without a position: this far right of the first atom. */
const DATA_DX = 0.25;

/** A V3000 value in quotes is kept with them; "" inside stands for one quote. */
const unquote = (text: string) => (text.length > 1 && text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1).replace(/""/g, '"') : text);

const textOf = (g: SGroup, ...tags: string[]) => {
  const f = g.fields.find((x) => tags.includes(x.tag) && x.text !== undefined);
  return f?.text === undefined ? undefined : unquote(f.text.trim()) || undefined;
};

/** The S-groups of a drawing as Indigo draws them: brackets, labels and data. Groups that draw nothing are left out. */
export function sgroupDrawings(doc: Doc): SGroupDrawing[] {
  const atoms = new Map((doc.molecules ?? []).flatMap((m) => m.atoms).map((a) => [a.id, [a.x, a.y] as Vec]));
  const out: SGroupDrawing[] = [];
  for (const g of doc.sgroups ?? []) {
    const points = sgroupAtoms(g).map((id) => atoms.get(id)).filter((p): p is Vec => p !== undefined);
    const d = g.type === 'DAT' ? dataDrawing(g, points) : BRACKETED.has(g.type) && points.length ? bracketDrawing(g, points) : null;
    if (d && (d.brackets.length || d.texts.length)) out.push(d);
  }
  return out;
}

function bracketDrawing(g: SGroup, points: Vec[]): SGroupDrawing {
  const centre: Vec = [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
  const lines = bracketLines(g, points);
  const right = lines.reduce((r, l) => (l[0][0] + l[1][0] > r[0][0] + r[1][0] ? l : r));
  const [low, high] = right[0][1] <= right[1][1] ? right : [right[1], right[0]];
  const sub = (at: Vec, text: string) => ({ kind: 'sub' as const, text, at: [at[0] + TEXT_DX, at[1] - TEXT_DY] as Vec });
  const sup = (at: Vec, text: string) => ({ kind: 'sup' as const, text, at: [at[0] + TEXT_DX, at[1] + TEXT_DY] as Vec });
  const texts: SGroupDrawing['texts'] = [];
  let drawn = true;
  if (g.type === 'SRU') {
    texts.push(sub(low, textOf(g, 'SMT', 'LABEL') ?? 'n'));
    const connect = (textOf(g, 'SCN', 'CONNECT') ?? 'EU').toUpperCase();
    if (connect !== 'HT') texts.push(sup(high, connect.toLowerCase()));
  } else if (g.type === 'MUL') {
    const count = textOf(g, 'SMT', 'MULT');
    if (count) texts.push(sub(low, count));
  } else if (g.type === 'SUP') {
    const label = textOf(g, 'SMT', 'LABEL');
    if (label) texts.push(sub(low, label));
    // A collapsed abbreviation shows its label only: its atoms stay drawn, since shapes can be bonded to them.
    drawn = g.fields.some((f) => f.tag === 'EXP' || (f.tag === 'ESTATE' && f.text?.trim() === 'E'));
  }
  return { group: g.id, brackets: drawn ? lines.map((l) => withTicks(l, centre)) : [], texts };
}

/** The bracket lines of the file (a bracket of zeros means none), or two vertical ones round the atoms. */
function bracketLines(g: SGroup, points: Vec[]): [Vec, Vec][] {
  const given = g.fields.filter((f) => (f.tag === 'SDI' || f.tag === 'BRKXYZ') && f.at?.length === 4 && f.at.some((n) => n !== 0))
    .map((f): [Vec, Vec] => [[f.at![0], f.at![1]], [f.at![2], f.at![3]]]);
  if (given.length) return given;
  const xs = points.map((p) => p[0]); const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs) - PAD, Math.max(...xs) + PAD, Math.min(...ys) - PAD, Math.max(...ys) + PAD];
  return [[[x0, y0], [x0, y1]], [[x1, y1], [x1, y0]]];
}

/** A bracket line with a tick at each end, pointing towards the group. */
function withTicks([a, b]: [Vec, Vec], centre: Vec): Vec[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len === 0) return [a, b];
  let n: Vec = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
  const mid: Vec = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (n[0] * (centre[0] - mid[0]) + n[1] * (centre[1] - mid[1]) < 0) n = [-n[0], -n[1]];
  const t = Math.min(TICK * len, TICK_MAX);
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  const tick = (p: Vec): Vec => [r(p[0] + n[0] * t), r(p[1] + n[1] * t)];
  return [tick(a), a, b, tick(b)];
}

/** A data group: its data (not the field name) at its position, absolute or from the first atom, else beside that atom. */
function dataDrawing(g: SGroup, points: Vec[]): SGroupDrawing | null {
  const text = g.fields.filter((f) => ['SCD', 'SED', 'FIELDDATA'].includes(f.tag)).map((f) => unquote(f.text ?? '')).join('').trim();
  if (!text) return null;
  const pos = g.fields.find((f) => f.tag === 'SDD' || f.tag === 'FIELDDISP');
  const first = points[0];
  let at: Vec | undefined;
  if (pos?.at) at = [pos.at[0], pos.at[1]];
  else if (pos?.text && first) {
    const dx = Number.parseFloat(pos.text.slice(0, 10)); const dy = Number.parseFloat(pos.text.slice(10, 20));
    if (Number.isFinite(dx) && Number.isFinite(dy)) at = [first[0] + dx, first[1] + dy];
  }
  if (!at && first) at = [first[0] + DATA_DX, first[1]];
  return at ? { group: g.id, brackets: [], texts: [{ kind: 'data', text, at }] } : null;
}
