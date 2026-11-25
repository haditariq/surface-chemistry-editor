export type Category = 'basic' | 'semantic';

export interface Shape {
  templateId: number;
  iconName: string;
  category: Category;
  w: number;
  h: number;
  url: string;
}
export interface ShapeGroup {
  id: string;
  label: string;
  description: string;
  shapes: Shape[];
}
export interface ShapeTab {
  id: number;
  label: string;
  groups: ShapeGroup[];
}
export interface Catalog {
  byId: Map<number, Shape>;
  tabs: Record<Category, ShapeTab[]>;
}

const CATEGORIES: Category[] = ['basic', 'semantic'];

export function parseCatalog(json: unknown, baseUrl: string): Catalog {
  const raw = json as Record<Category, any[]>;
  const byId = new Map<number, Shape>();
  const tabs: Record<Category, ShapeTab[]> = { basic: [], semantic: [] };
  for (const category of CATEGORIES) {
    tabs[category] = (raw[category] ?? []).map((tab) => ({
      id: tab.id,
      label: tab.label,
      groups: (tab.subTabs ?? []).map((group: any): ShapeGroup => ({
        id: String(group.id),
        label: group.label,
        description: group.description,
        shapes: (group.shapes ?? []).map((s: any): Shape => {
          const shape: Shape = {
            templateId: s.template_id,
            iconName: s.iconName,
            category,
            w: s.width,
            h: s.height,
            url: `${baseUrl}polymerShapes/${category}/${s.iconName}.svg`,
          };
          byId.set(shape.templateId, shape);
          return shape;
        }),
      })),
    }));
  }
  return { byId, tabs };
}

export async function loadCatalog(baseUrl = './'): Promise<Catalog> {
  const res = await fetch(`${baseUrl}catalog/surfaceChemistryShapes.json`);
  if (!res.ok) throw new Error(`Failed to load catalog: ${res.status}`);
  return parseCatalog(await res.json(), baseUrl);
}
