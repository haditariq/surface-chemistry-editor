import type { TextRun } from '../model/types';

type Flag = 'bold' | 'italic' | 'underline' | 'sub' | 'sup';
const FLAGS: Flag[] = ['bold', 'italic', 'underline', 'sub', 'sup'];
const DRAFT_STYLE: Record<Flag, string> = {
  bold: 'BOLD', italic: 'ITALIC', underline: 'UNDERLINE', sub: 'SUBSCRIPT', sup: 'SUPERSCRIPT',
};
const STYLE_TO_FLAG: Record<string, Flag> = Object.fromEntries(
  FLAGS.map((f) => [DRAFT_STYLE[f], f]),
) as Record<string, Flag>;

export interface QuillDelta { ops: { insert: string; attributes?: Record<string, unknown> }[] }

const oneLine = (s: string) => s.replace(/\r\n|\r|\n/g, ' ');
const sameStyle = (a: TextRun, b: TextRun) => FLAGS.every((f) => !!a[f] === !!b[f]);

export function normalizeRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (last && sameStyle(last, run)) last.text += run.text;
    else out.push({ ...run });
  }
  return out;
}

export function runsToPlainText(runs: TextRun[]): string {
  return runs.map((r) => r.text).join('');
}

export function runsToDraft(runs: TextRun[], key: string): string {
  const clean = normalizeRuns(runs.map((r) => ({ ...r, text: oneLine(r.text) })));
  const ranges: { offset: number; length: number; style: string }[] = [];
  let offset = 0;
  for (const run of clean) {
    for (const f of FLAGS) {
      if (run[f]) ranges.push({ offset, length: run.text.length, style: DRAFT_STYLE[f] });
    }
    offset += run.text.length;
  }
  return JSON.stringify({
    blocks: [{
      key, text: runsPlain(clean), type: 'unstyled', depth: 0,
      inlineStyleRanges: ranges, entityRanges: [], data: {},
    }],
    entityMap: {},
  });
}
const runsPlain = runsToPlainText;

interface DraftBlock {
  key?: string; text?: string;
  inlineStyleRanges?: { offset: number; length: number; style: string }[];
}

function blockToRuns(block: DraftBlock): TextRun[] {
  const text = oneLine(block.text ?? '');
  const flags: Set<Flag>[] = Array.from({ length: text.length }, () => new Set<Flag>());
  for (const r of block.inlineStyleRanges ?? []) {
    const flag = STYLE_TO_FLAG[r.style];
    if (!flag) continue;
    const end = Math.min(text.length, r.offset + r.length);
    for (let i = Math.max(0, r.offset); i < end; i++) flags[i].add(flag);
  }
  const runs: TextRun[] = [];
  for (let i = 0; i < text.length; i++) {
    const run: TextRun = { text: text[i] };
    for (const f of FLAGS) if (flags[i].has(f)) run[f] = true;
    runs.push(run);
  }
  return normalizeRuns(runs);
}

export function draftToRuns(json: string): { runs: TextRun[]; key?: string } {
  const data = JSON.parse(json) as { blocks?: DraftBlock[] };
  const blocks = data.blocks ?? [];
  const runs: TextRun[] = [];
  blocks.forEach((b, i) => {
    if (i > 0) runs.push({ text: ' ' });
    runs.push(...blockToRuns(b));
  });
  const key = blocks[0]?.key;
  const result: { runs: TextRun[]; key?: string } = { runs: normalizeRuns(runs) };
  if (key !== undefined) result.key = key;
  return result;
}

interface Part {
  text?: string; bold?: boolean; italic?: boolean; underline?: boolean; subscript?: boolean; superscript?: boolean;
}

export function paragraphsToRuns(json: string): TextRun[] {
  const data = JSON.parse(json) as { paragraphs?: { parts?: Part[] }[] };
  const runs: TextRun[] = [];
  (data.paragraphs ?? []).forEach((p, i) => {
    if (i > 0) runs.push({ text: ' ' });
    for (const part of p.parts ?? []) {
      const run: TextRun = { text: oneLine(part.text ?? '') };
      if (part.bold) run.bold = true;
      if (part.italic) run.italic = true;
      if (part.underline) run.underline = true;
      if (part.subscript) run.sub = true;
      if (part.superscript) run.sup = true;
      runs.push(run);
    }
  });
  return normalizeRuns(runs);
}

export function parseLabelContent(json: string): { runs: TextRun[]; key?: string } {
  try {
    const data = JSON.parse(json);
    if (data && typeof data === 'object') {
      if (Array.isArray(data.blocks)) return draftToRuns(json);
      if (Array.isArray(data.paragraphs)) return { runs: paragraphsToRuns(json) };
    }
  } catch {
    /* not JSON: treat as plain text */
  }
  return { runs: normalizeRuns([{ text: oneLine(json) }]) };
}

export function runsToDelta(runs: TextRun[]): QuillDelta {
  const ops = normalizeRuns(runs.map((r) => ({ ...r, text: oneLine(r.text) }))).map((r) => {
    const attributes: Record<string, unknown> = {};
    if (r.bold) attributes.bold = true;
    if (r.italic) attributes.italic = true;
    if (r.underline) attributes.underline = true;
    if (r.sub) attributes.script = 'sub';
    else if (r.sup) attributes.script = 'super';
    return Object.keys(attributes).length ? { insert: r.text, attributes } : { insert: r.text };
  });
  return { ops };
}

export function deltaToRuns(delta: QuillDelta): TextRun[] {
  const runs: TextRun[] = [];
  for (const op of delta.ops ?? []) {
    if (typeof op.insert !== 'string') continue;
    const a = op.attributes ?? {};
    const run: TextRun = { text: oneLine(op.insert) };
    if (a.bold) run.bold = true;
    if (a.italic) run.italic = true;
    if (a.underline) run.underline = true;
    if (a.script === 'sub') run.sub = true;
    else if (a.script === 'super') run.sup = true;
    runs.push(run);
  }
  return normalizeRuns(runs);
}
