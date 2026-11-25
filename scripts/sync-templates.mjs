// Usage: node scripts/sync-templates.mjs <chemotionPath>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const chemotion = process.argv[2];
if (!chemotion) {
  console.error('Usage: sync-templates.mjs <chemotionPath>');
  process.exit(1);
}
const root = path.resolve(import.meta.dirname, '..');
const catalogDir = path.join(root, 'public', 'catalog');
const shapesDir = path.join(root, 'public', 'polymerShapes');
fs.mkdirSync(catalogDir, { recursive: true });

const jsonSrc = path.join(chemotion, 'public', 'json', 'surfaceChemistryShapes.json');
const jsonDest = path.join(catalogDir, 'surfaceChemistryShapes.json');
fs.copyFileSync(jsonSrc, jsonDest);
const catalog = JSON.parse(fs.readFileSync(jsonSrc, 'utf8'));

fs.rmSync(shapesDir, { recursive: true, force: true });
const manifest = {};
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
manifest['catalog/surfaceChemistryShapes.json'] = hash(jsonDest);

let copied = 0;
for (const category of Object.keys(catalog)) {
  for (const tab of catalog[category]) {
    for (const group of tab.subTabs) {
      for (const shape of group.shapes) {
        const rel = `${category}/${shape.iconName}.svg`;
        const dest = path.join(shapesDir, rel);
        if (fs.existsSync(dest)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(chemotion, 'public', 'polymerShapes', rel), dest);
        manifest[`polymerShapes/${rel}`] = hash(dest);
        copied += 1;
      }
    }
  }
}
fs.writeFileSync(path.join(catalogDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Copied ${copied} SVGs`);
