import { useLayoutEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { labelSvgParts, toJsxAttrs } from '../io/labelSvg';
import type { Label, Vec } from '../model/types';

export type LabelSizes = Map<string, { w: number; h: number }>;

export function LabelView({ label, at, scale, sizes }: {
  label: Label; at: Vec; scale: number; sizes: MutableRefObject<LabelSizes>;
}) {
  const ref = useRef<SVGTextElement>(null);
  // Report the measured box in world units for hitLabel.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const map = sizes.current;
    try {
      const b = el.getBBox();
      map.set(label.id, { w: b.width / scale, h: b.height / scale });
    } catch { /* not rendered (e.g. jsdom): leave unmeasured */ }
    return () => { map.delete(label.id); };
  }, [label.id, label.runs, scale, sizes]);
  const k = scale / 40;
  // xmlSpace as in the SVG export: a collapsed space has no characters, so its run's dy would be ignored.
  return (
    <text ref={ref} data-label={label.id} x={at[0]} y={at[1]} fontFamily="Arial" fontSize={`${13 * k}px`}
      dominantBaseline="central" fill="#000000" xmlSpace="preserve" style={{ userSelect: 'none' }}>
      {labelSvgParts(label.runs, k).map((p, i) => <tspan key={i} {...toJsxAttrs(p.attrs)}>{p.text}</tspan>)}
    </text>
  );
}
