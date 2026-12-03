import type { TextRun } from '../model/types';

/** Sub/sup font size (px at 100%) and baseline offsets: down 0.3em, up 0.6em of that font, as atom labels do. */
const SMALL_PX = 10;
const SUB_PX = 0.3 * SMALL_PX;
const SUP_PX = -0.6 * SMALL_PX;

/** `k` scales sizes (viewport scale / 40); the SVG export uses the default 1.
 * tspan attributes per text run; shared by the canvas and the SVG export so both look the same.
 * Sub/sup use dy, not baseline-shift (Firefox ignores baseline-shift). dy is relative to the previous
 * run, so each run moves from the current baseline to its own and normal text returns to 0. */
export function labelSvgParts(runs: TextRun[], k = 1): Array<{ text: string; attrs: Record<string, string> }> {
  let baseline = 0;
  // A browser ignores dy on a tspan without characters, so an empty run would shift all text after it.
  return runs.filter((r) => r.text !== '').map((r) => {
    const attrs: Record<string, string> = {};
    const target = r.sub ? SUB_PX * k : r.sup ? SUP_PX * k : 0;
    const dy = Number((target - baseline).toFixed(4)) + 0; // "+ 0" turns -0 into 0
    if (dy !== 0) attrs.dy = String(dy);
    baseline = target;
    if (r.bold) attrs['font-weight'] = '700';
    if (r.italic) attrs['font-style'] = 'italic';
    if (r.underline) attrs['text-decoration'] = 'underline';
    if (r.sub || r.sup) attrs['font-size'] = `${SMALL_PX * k}px`;
    return { text: r.text, attrs };
  });
}

/** JSX wants camelCase attribute names; the string export keeps the SVG (kebab-case) names. */
export function toJsxAttrs(attrs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) out[k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  return out;
}
