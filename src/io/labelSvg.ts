import type { TextRun } from '../model/types';

/** `k` scales sizes (viewport scale / 40); the SVG export uses the default 1.
 * tspan attributes per text run; shared by the canvas and the SVG export so both look the same. */
export function labelSvgParts(runs: TextRun[], k = 1): Array<{ text: string; attrs: Record<string, string> }> {
  return runs.map((r) => {
    const attrs: Record<string, string> = {};
    if (r.bold) attrs['font-weight'] = '700';
    if (r.italic) attrs['font-style'] = 'italic';
    if (r.underline) attrs['text-decoration'] = 'underline';
    if (r.sub || r.sup) {
      attrs['baseline-shift'] = r.sub ? 'sub' : 'super';
      attrs['font-size'] = `${10 * k}px`;
    }
    return { text: r.text, attrs };
  });
}

/** JSX wants camelCase attribute names; the string export keeps the SVG (kebab-case) names. */
export function toJsxAttrs(attrs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) out[k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  return out;
}
