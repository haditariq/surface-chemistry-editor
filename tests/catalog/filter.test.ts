import { describe, expect, it } from 'vitest';
import { filterTabs } from '../../src/catalog/filter';
import type { ShapeTab } from '../../src/catalog/catalog';

const shape = (templateId: number, iconName: string) => ({ templateId, iconName, category: 'basic' as const, w: 1, h: 1, url: '' });
const tabs: ShapeTab[] = [
  { id: 1, label: 'Active Phase', groups: [
    { id: 'g1', label: 'Hexagons', description: '', shapes: [shape(1, 'hex_blue'), shape(2, 'hex_red')] },
    { id: 'g2', label: 'Circles', description: '', shapes: [shape(3, 'dot_red')] },
  ] },
  { id: 2, label: 'Support', groups: [{ id: 'g3', label: 'Slabs', description: '', shapes: [shape(4, 'slab_grey')] }] },
];

describe('filterTabs', () => {
  it('empty query keeps everything', () => {
    expect(filterTabs(tabs, '  ')).toBe(tabs);
  });
  it('matches the iconName, case-insensitively, keeping only matching shapes', () => {
    const r = filterTabs(tabs, 'RED');
    expect(r.map((t) => t.label)).toEqual(['Active Phase']);
    expect(r[0].groups.map((g) => g.shapes.map((s) => s.templateId))).toEqual([[2], [3]]);
  });
  it('a subTab label match keeps that whole group', () => {
    const r = filterTabs(tabs, 'hexag');
    expect(r).toHaveLength(1);
    expect(r[0].groups).toHaveLength(1);
    expect(r[0].groups[0].shapes).toHaveLength(2);
  });
  it('a tab label match keeps the whole tab', () => {
    const r = filterTabs(tabs, 'support');
    expect(r.map((t) => t.id)).toEqual([2]);
    expect(r[0].groups[0].shapes).toHaveLength(1);
  });
  it('no match gives nothing', () => {
    expect(filterTabs(tabs, 'zzz')).toEqual([]);
  });
});
