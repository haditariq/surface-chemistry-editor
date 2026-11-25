import type { ShapeTab } from './catalog';

/**
 * Shapes matching `query` (case-insensitive) on iconName, subTab (group) label or tab label.
 * A tab or group label match keeps everything under it; an iconName match keeps just that shape.
 */
export function filterTabs(tabs: ShapeTab[], query: string): ShapeTab[] {
  const q = query.trim().toLowerCase();
  if (!q) return tabs;
  const has = (s: string) => s.toLowerCase().includes(q);
  const out: ShapeTab[] = [];
  for (const tab of tabs) {
    if (has(tab.label)) { out.push(tab); continue; }
    const groups = tab.groups.flatMap((g) => {
      if (has(g.label)) return [g];
      const shapes = g.shapes.filter((s) => has(s.iconName));
      return shapes.length ? [{ ...g, shapes }] : [];
    });
    if (groups.length) out.push({ ...tab, groups });
  }
  return out;
}
