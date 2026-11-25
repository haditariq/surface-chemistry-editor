# Surface Chemistry Editor

An embeddable, browser-based editor for **solid surface chemistry drawings**: supports, active phases,
promoters and other template shapes, joined by chemical bonds and annotated with rich-text labels.
Drawings are saved as standard **MDL molfiles**, so they can be stored next to ordinary structures in an
electronic lab notebook.

- 95 template shapes in two catalogs (basic and semantic), drag-and-drop or click to add
- 14 bond types, including wedge, hash, wavy, cis/trans, aromatic, **dative** and **hydrogen** bonds
- Resizable shapes (corners keep the aspect ratio, `Shift` resizes freely)
- One rich-text label per shape (bold, italic, underline, subscript, superscript)
- Undo/redo, zoom/pan, rubber-band selection, context menu, keyboard shortcuts
- Molfile, JSON and SVG export; molfile and JSON import
- Runs in an `<iframe>` and is controlled through a small JavaScript API

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
```

Open `http://localhost:5173/?fixture=sample731` to start with a sample drawing (development builds only).

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Production build into `dist/` (static files, relative paths) |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Browser tests (Playwright; builds and serves `dist/` on port 5191) |
| `npm run sync-templates -- <path>` | Copy the shape catalog and SVGs from a host checkout (see [Shapes](#shapes)) |

Requires Node.js 20 or newer.

## Embedding

`npm run build` produces a static folder. Serve `dist/` from any path and load it in an iframe:

```html
<iframe id="surface-editor" src="/editors/surface/index.html"></iframe>
```

When the editor is ready it posts `{ eventType: 'init' }` to its parent window once. From then on the
API is available on the iframe's window:

```js
const editor = document.getElementById('surface-editor').contentWindow.surfaceEditor;

await editor.setMolecule(molfile);       // load a molfile (resets undo history)
const mol = editor.getMolfile();         // current drawing as a molfile (synchronous)
const svg = await editor.getSVG();       // picture of the drawing, shapes embedded
editor.isEmpty();                        // true when there is nothing to save
const json = editor.getDocument();       // native JSON document
editor.setDocument(json);
const off = editor.subscribe('change', () => { /* drawing changed */ });
```

`dev/host.html` is a minimal host page that uses this contract; the e2e suite tests against it.

### Structures with real atoms

The editor draws shapes, not atoms. If `setMolecule` receives a molfile that contains chemical atoms
(anything other than `R#` placeholders and legacy pseudo-atoms), the editor **does not convert it**.
It shows a notice instead, `getMolfile()` returns the original molfile unchanged, and `getSVG()`
returns an empty string, so the host can render the picture itself. Nothing is lost by opening and
saving such a structure.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Esc` | Select tool / cancel |
| `T` | Text tool (click a shape to label it) |
| `B` | Bond tool |
| `F` | Fit drawing to view |
| `Del` / `Backspace` | Delete selection |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `Ctrl+S` / `Ctrl+O` | Save / open dialog |
| `Ctrl+,` / `Ctrl+.` | Subscript / superscript while editing a label |
| `Shift` + drag a corner | Resize without keeping the aspect ratio |
| Mouse wheel | Zoom |

## Molfile format

Every shape is written as an `R#` atom at the shape's centre. The coordinates are in molfile units
(1 unit = 40 px, y up). The bonds between shapes are ordinary molfile bonds. Files are written as
**V2000**, or as **V3000** when the drawing contains a dative or hydrogen bond, since V2000 has no
standard code for those.

After `M  END` the editor writes three SD data blocks:

```
M  END
> <PolymersList>
0/93/1.00-3.00 1/2/1.50-3.00
> <TextNode>
0#nyh26i#t_93_0#{"blocks":[{"key":"nyh26i","text":"A-2o4",…}],"entityMap":{}}
1#gkaemg#t_2_1#{"blocks":[{"key":"gkaemg","text":"A-204",…}],"entityMap":{}}
> </TextNode>
> <SurfaceChemistry>
{"v":2,"shapes":[{"atom":0,"template":93,"h":1,"w":3,"label":{"text":"A-2o4","key":"nyh26i","dx":1.75,"dy":0}},{"atom":1,"template":2,"h":1.5,"w":3,"label":{"text":"A-204","runs":[{"t":"A-20"},{"t":"4","sub":true}],"key":"gkaemg","dx":1.25,"dy":0}}],"bonds":[{"bond":0,"type":"single","from":[0,0],"to":[0,0]}]}
$$$$
```

| Block | Contents | Read by |
|---|---|---|
| `PolymersList` | `atomIndex/templateId/height-width` per shape | legacy tools and this editor (fallback) |
| `TextNode` | one Draft.js label per shape: `atomIndex#key#t_<templateId>_<atomIndex>#<json>` | legacy tools and this editor (fallback) |
| `SurfaceChemistry` | everything this editor needs, as **one line of JSON** | this editor |

### The `SurfaceChemistry` block (version 2)

| Field | Meaning |
|---|---|
| `v` | format version, `2` |
| `shapes[]` | one entry per atom, in atom order |
| `shapes[].atom` | atom index (0-based) |
| `shapes[].template` | shape id in the catalog |
| `shapes[].h`, `.w` | size in molfile units |
| `shapes[].label.text` | label as plain text (always present) |
| `shapes[].label.runs` | only when the label is formatted: `[{ t, b?, i?, u?, sub?, sup? }]` |
| `shapes[].label.key` | Draft.js block key, the same one as in `TextNode` |
| `shapes[].label.dx`, `.dy` | label position relative to the shape centre |
| `bonds[]` | one entry per molfile bond, in bond order |
| `bonds[].type` | bond type name, for readability only (the bond table is authoritative) |
| `bonds[].from`, `.to` | attachment point on each shape, relative to its centre |

Positions and connectivity always come from the molfile atom and bond tables. When reading a file, the
editor uses the `SurfaceChemistry` block only if it matches the tables (same number of atoms and bonds,
valid fields). Otherwise it shows a warning and falls back to `PolymersList`, `TextNode` and the older
`SurfaceEditorLayout` (version 1) block. Files that have only `PolymersList`/`TextNode`, or legacy
`A n` / `t_<id>_<n>` alias lines, load as well.

## SVG export

`getSVG()` returns a standalone SVG. The shape images are embedded as base64 data URIs, so the file
has no external references. The SVG carries the title `epam-ketcher-ssc`, which existing hosts use to
recognise client-rendered surface chemistry pictures.

## Shapes

The shape catalog lives in `public/catalog/surfaceChemistryShapes.json`, and the SVG files in
`public/polymerShapes/{basic,semantic}/`. `npm run sync-templates -- <path-to-host-checkout>` copies
both from a host application's `public/` folder and writes `public/catalog/manifest.json` with
checksums.

## Project layout

```
src/
  api/        iframe API (window.surfaceEditor)
  canvas/     SVG canvas, gestures, zoom/pan, hover and selection highlights
  catalog/    shape catalog loading and filtering
  geometry/   hit testing, bond segments, bond shapes
  io/         molfile reader/writer, rich text, SVG export, JSON format, file dialogs
  model/      document types, reducer, undo history, bond types, ids
  theme/      SCSS theme
  ui/         React components (toolbar, shape panel, dialogs, label editor, context menu)
tests/        unit tests and molfile fixtures
e2e/          Playwright browser tests
dev/host.html minimal iframe host used by the e2e tests
```

## Testing

```bash
npm run typecheck && npm test && npm run test:e2e
```

If headless Chromium on your machine does not render frames (Playwright's `waitForFunction` then
times out on every test), run the browser tests in Firefox instead:

```bash
npx playwright install firefox
npx playwright test --browser=firefox
```

## License

[MIT](LICENSE)
