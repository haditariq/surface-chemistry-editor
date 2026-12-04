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

**Download:** [latest release](https://github.com/haditariq/surface-chemistry-editor/releases/latest)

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
| `npm run build:dev` | The same build with the development version (see [Versions](#versions)) |
| `npm run typecheck` | TypeScript check |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Browser tests (Playwright; builds and serves `dist/` on port 5191) |
| `npm run release` | Build `release/surface-chemistry-editor-standalone-<version>.zip` |
| `npm run build:site` | Build the demo site into `site/` (demo page plus editor in `site/editor/`) |
| `npm run sync-templates -- <path>` | Copy the shape catalog and SVGs from a host checkout (see [Shapes](#shapes)) |

Requires Node.js 20 or newer.

## Embedding

Each release has a ready-made `standalone.zip` (the same file is also attached as
`surface-chemistry-editor-standalone-<version>.zip`, and `SHA256SUMS.txt` lists both checksums). A host can
always download `https://github.com/haditariq/surface-chemistry-editor/releases/download/<tag>/standalone.zip`.
The zip holds one `standalone/` folder: `index.html`, the bundled `assets/`, the shape catalog and all shape SVGs. Every
path is relative, so the folder can be served from any URL. To build it yourself, run `npm run build`
and use `dist/`. Load it in an iframe:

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
editor.version;                          // { version, channel, buildDate, buildTime } (UTC)
editor.isEmpty();                        // true when there is nothing to save
const json = editor.getDocument();       // native JSON document
editor.setDocument(json);
const off = editor.subscribe('change', () => { /* drawing changed */ });
```

`dev/host.html` is a minimal host page that uses this contract; the e2e suite tests against it.

### Structures with real atoms

Molecules made in Ketcher (chemical atoms next to the surface shapes) open as **locked blocks**. You can
move them, delete them and bond shapes to their atoms, but not edit them. Their chemistry (atom symbols,
charges, isotopes, atom-atom bonds, stereo, V3000 stereo groups, the chiral flag and the `M  CHG`/`RAD`/`ISO`
lines) is written
back unchanged; only coordinates change, and only by moving the whole block. Atoms and bonds keep their file
order, with one exception: atoms that are connected are always written together, so atoms can be
renumbered. Add to canvas refuses molecules that cannot share a file without changing their meaning
(V2000 with V3000, different chiral flags with stereo, or different ways of storing charges, radicals or
isotopes). When two drawings are combined, racemic and relative stereo groups of the added drawing get new
numbers, so they stay separate. `getSVG()` draws the molecules together with the shapes, but not the labels
of stereo groups (abs, &1, or1).

Atom labels on the canvas and in `getSVG()` follow Indigo's rules:

- **Hydrogens** are counted from the element, its charge, its radical electrons and its bonds, including
  bonds to shapes. A valence stored in the file takes precedence.
- **Isotopes** show their mass number before the symbol (¹³C).
- **Aliases** are kept in the file and drawn as Ketcher draws them: a non-empty alias replaces the atom's label as plain text (no implicit H; digits are not subscripts). An empty alias changes nothing. Indigo's pictures (the server picture in Chemotion) still show the atom's own label.
- **Radicals** show `:` (singlet), `•` (doublet) or `••` (triplet) after the symbol.
- A bonded carbon has no label unless it has a charge, an isotope, a radical or an unusual valence.

A placeholder atom (`R#`, `A`, `AH`, `Q`, `QH`, `*`, `R`, `R1`…, `Pol`, `Mod`) that nothing in the file marks as a
shape is part of its molecule if it is connected to an atom that is not a placeholder without going through a
shape, also when it has an R-group number or an ordinary alias. It is written back unchanged and never turned
into a shape. Shapes can be bonded to such atoms, except to an `R#`. An `R#` with R-group numbers is shown as
"R1,R4".

Query and pseudo atoms are kept as well: any symbol without spaces, quotes or brackets (`X`, `M`, `G`, `Xx`, a long
V3000 name such as `Resin`), V3000 atom lists (`[C,N]`, `NOT[F,Cl]`) and V2000 atom lists (`L` with its `M  ALS`
line), shown as Indigo draws them (`[#6,#7]`, `[!F!Cl]`). So are the query properties `M  RBC`, `SUB`, `UNS`,
custom queries (`M  MRV SMA`), attachment points (`M  APO`, V3000 `ATTCHORD=`), R-group numbers (`M  RGP`, V3000
`RGROUPS=`) on a locked `R#`, bonds to one of several atoms (V3000 `ENDPTS=`) and V3000 `LINKNODE` rows. Atoms that
refer to each other this way form one molecule; references are renumbered when the file is written.
As in Indigo's own picture, a drawing with any query feature (A, Q, X, an atom list, a ring bond, substitution or unsaturation count, or a custom query) shows no implicit hydrogens on any atom; `*`, G, pseudo atoms, R-group numbers and attachment points do not count as query features.

**S-groups** (the V2000 `M  STY` lines with the lines that belong to them, and the V3000 `SGROUP` block) are kept
too: polymer brackets, copolymers, generic and data groups, superatoms and repeated units. The atoms of one group
form one molecule, even without a bond between them, so a group is never moved or deleted in part. Groups, their
atoms, bonds, parents and attachment points are renumbered when the file is written; brackets and data positions
move with the molecule, and texts are written unchanged. A new bond from a shape joins the group's list of
crossing bonds (`SBL`, `XBONDS`) only if the group has such a list. When two drawings are combined, the added
groups get new numbers. The canvas and `getSVG()` draw the atoms of every group, also the atoms of a collapsed
superatom and every copy of a repeated unit, and the groups as Indigo draws them: brackets for `SRU`, `MUL`,
`GEN` and an expanded `SUP`, at the `SDI` / `BRKXYZ` positions of the file or else round the atoms; an `SRU`
label (`n` if none) below right and its connectivity (`hh`, or `eu` when it is missing) above right, head-to-tail
not shown; the count of a `MUL`; the label of a `SUP` (a collapsed one without brackets, since its atoms stay
drawn); and the data of a `DAT` at its position, or beside its first atom. Like Indigo, nothing is drawn for
`COP`, `MOD`, `MON`, `MER`, `CRO`, `GRA`, `ANY`, `COM`, `MIX` and `FOR`.

If a molfile uses a feature the editor cannot keep losslessly, the editor **does not convert it**. It shows
a notice, `getMolfile()` returns the original molfile unchanged, and `getSVG()` returns an empty string,
so the host can render the picture itself. Nothing is lost by opening and saving such a structure.
These features trigger that protection:

| Reason | Meaning |
|---|---|
| `atom <symbol>` | an atom symbol with a space, quote or bracket (other than a V3000 atom list), or a bare `NOT`; or, in a file with real atoms, a placeholder that no `PolymersList` entry, legacy `t_<id>_<n>` alias (read only when there is no `PolymersList`) or `SurfaceChemistry` entry marks as a shape and that is not connected to the chemistry (see above), has a shape alias such as `t_95`, or the file has an unusable `SurfaceChemistry` block. In a file without real atoms every placeholder is a shape (a bead if it has no entry). |
| `atom list` | an `L` atom without its list, an `M  ALS` line that is malformed, repeated or not on an `L` atom, or a list count in the counts line other than the number of `M  ALS` lines (the old list block) |
| `property M  <tag>` | a V2000 `M  ` line this editor does not keep (for example `M  MRV` other than one `SMA` per atom). `M  ALS` is reported as `atom list`. An `M  RGP` line is a reason if it is malformed or lists a missing atom or a chemical atom other than a locked `R#`; R-group numbers on shape atoms are dropped with a warning. |
| `alias on a chemical atom` | an alias (`A  ` line) on a real atom that marks a shape (`t_95`, or `t_95_0` anywhere in it), looks like another line of the file (it starts with `M  `, `>` or `$$$$`), is missing its text line, or is the atom's second alias. Any other alias, including an empty one, is kept. |
| `S-group` | a group this editor cannot keep losslessly: a field it does not know, a group without atoms, a group number used twice, a parent that is missing or contains the group itself, a text with a line break or with a shape alias such as `t_95_0`, an atom of a shape in the group, or a bond in it that is not on a chemical atom |
| `V3000 <name> block` | any V3000 block other than `CTAB`, `ATOM`, `BOND` and `SGROUP` (for example `RGROUP`, `TEMPLATE`). A `COLLECTION` block is kept if it holds only stereo groups (`MDLV30/STEABS`, `STERACn`, `STERELn`) on chemical atoms, each group once and each atom in at most one; otherwise it is a reason too. |
| `V3000 <keyword> row` | a V3000 row outside the atom and bond blocks other than `COUNTS` and `LINKNODE`; for `LINKNODE`, one that is malformed or names a missing atom or a shape |
| `V3000 reference list` | an atom or bond row with a parenthesised list other than `RGROUPS=` (atoms), `ATTCHORD=` (atoms) and `ENDPTS=` (bonds), or one of those that is malformed, names a missing atom or a shape, or is on a shape or a bond to a shape. `RGROUPS=` is kept on a locked `R#` only; on a shape its numbers are dropped with a warning. |
| `reaction or R-group file` | a file starting with `$RXN`, `$RGP` or `$MDL` |
| `group abbreviation` | a V2000 `G  ` line |
| `atom value` | a V2000 `V  ` line |

In files with real atoms, these are reasons too:

| Reason | Meaning |
| --- | --- |
| `PolymersList that does not match the atoms` | an entry without a placeholder atom, or (without a valid `SurfaceChemistry` block) an entry that does not name the atom it would go to |
| `atom columns hidden by M  CHG/RAD/ISO` | a V2000 charge, radical or mass column that such a line hides and that no entry replaces; programs read these differently. Charge columns under an `M  CHG` line are fine |
| `several structures in one file` | anything but blank lines after the first `$$$$` |
| `no M  END` | the `M  END` line is missing |
| `other data before M  END` | a data block the editor does not own before `M  END` |

A molfile that **cannot be read completely** is protected in the same way (the notice says "could not be read
completely"), in every file, with or without shapes. Opening it as a blank or partial drawing would let a
save replace the original. The Open dialog refuses such a file, both for "Open as new" and "Add to canvas".
Empty or white-space-only input is not affected: it is a new, empty drawing.

| Reason | Meaning |
| --- | --- |
| `no V2000/V3000 counts line` | non-empty text that is not a molfile |
| `Could not read molfile: …` | any other error while reading, such as a counts line without numbers |
| `fewer atom rows than the counts line says`, `fewer bond rows …` | the file ends inside the V2000 table |
| `an atom row that cannot be read` | an atom without usable coordinates, for example because the next line of the file (`M  END`, a property line or a data block) stands where an atom row should be |
| `a bond row that cannot be read` | a bond row without usable numbers, including another line where a bond row should be |
| `a bond to a missing atom` | a V2000 bond to atom 0 or beyond the atoms, or a V3000 bond to an atom id that does not exist |
| `more rows than the counts line says` | a V2000 atom or bond row after the table, outside a data block |
| `a COUNTS row that does not match the atoms and bonds` | a V3000 file with one connection table whose `COUNTS` differ from its rows |
| `a V3000 ATOM block without its end`, `… BOND block …` | the file ends inside the block |

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Esc` | Select tool / cancel |
| `T` | Text tool (click a shape to label it) |
| `B` | Bond tool |
| `F` | Fit drawing to view (zooms to 100% at most; zoom in by hand for more) |
| `Del` / `Backspace` | Delete selection |
| `Ctrl+Del` | Clear canvas (also the eraser button; undo with `Ctrl+Z`) |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `Ctrl+S` / `Ctrl+O` | Save / open dialog |
| `Ctrl+V` | Paste a molfile or editor JSON onto the canvas, like "Add to canvas" (one undo step). A paste that cannot be added opens the Open dialog with the text and the reason |
| `Ctrl+,` / `Ctrl+.` | Subscript / superscript while editing a label |
| `Shift` + drag a corner | Resize without keeping the aspect ratio |
| Mouse wheel | Zoom |

## Molfile format

Every shape is written as an `R#` atom at the shape's centre. In a mixed file the real atoms of the
molecules are written too, and the shapes are bonded to them with ordinary bonds. The coordinates are
in molfile units (1 unit = 40 px, y up). The bonds between shapes are ordinary molfile bonds. Files
are written as **V2000**, or as **V3000** when the drawing contains a dative or hydrogen bond, since
V2000 has no standard code for those. A **mixed** file (one with molecules) keeps the CTAB version it
was read with, V2000 or V3000, and its chiral flag (V2000 counts line, V3000 `COUNTS` row);
pure-surface files always write 0. In a V2000 mixed file, dative and hydrogen bonds are written as
bond codes 9 and 10 (as Ketcher does), and read back from those codes.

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
| `PolymersList` | `atomIndex/templateId/height-width` per shape (absolute atom index) | legacy tools and this editor (fallback) |
| `TextNode` | one Draft.js label per shape: `index#key#t_<templateId>_<index>#<json>`, where `index` is the shape's ordinal among the shapes (equal to the atom index when there are no molecules) | legacy tools and this editor (fallback) |
| `SurfaceChemistry` | everything this editor needs, as **one line of JSON** | this editor |

Atoms that are connected by bonds are always next to each other in the atom table: groups come in the
order of their first atom, and atoms keep their order inside a group. Some tools regroup the atoms like
this when they open a file. A table that is already grouped is not affected by that, so the atom indices
in `PolymersList` stay valid.

Any other SD data blocks after `M  END` are written back after these, unchanged, except `TextNodeMeta`
(written by Chemotion's Ketcher next to `TextNode`), which the editor drops: its labels come from
`TextNode`.

### The `SurfaceChemistry` block (version 2)

| Field | Meaning |
|---|---|
| `v` | format version, `2` |
| `shapes[]` | one entry per **shape** atom, in atom order; real atoms of molecules are not listed |
| `shapes[].atom` | absolute atom index in the molfile (0-based) |
| `shapes[].template` | shape id in the catalog |
| `shapes[].h`, `.w` | size in molfile units |
| `shapes[].label.text` | label as plain text (always present) |
| `shapes[].label.runs` | only when the label is formatted: `[{ t, b?, i?, u?, sub?, sup? }]` |
| `shapes[].label.key` | Draft.js block key, the same one as in `TextNode` |
| `shapes[].label.dx`, `.dy` | label position relative to the shape centre |
| `bonds[]` | one entry per molfile bond that has a shape at one end, in bond order; atom-atom bonds of molecules are not listed |
| `bonds[].type` | bond type name, for readability only (the bond table is authoritative) |
| `bonds[].from`, `.to` | attachment point on each shape, relative to its centre |

Positions and connectivity always come from the molfile atom and bond tables. When reading a file, the
editor uses the `SurfaceChemistry` block only if it matches the tables: `shapes[]` lists exactly the
shape atoms and `bonds[]` exactly the bonds with a shape end, both in file order, with valid fields
(real atoms and atom-atom bonds are not counted). Otherwise it shows a warning and falls back to
`PolymersList`, `TextNode` and the older `SurfaceEditorLayout` (version 1) block. Files that have only
`PolymersList`/`TextNode`, or legacy `A n` / `t_<id>_<n>` alias lines, load as well. Older files with
`PolymersList` before `M  END` load too; the list then ends at the next property line or at `M  END`.

## SVG export

`getSVG()` returns a standalone SVG. The shape images are embedded as base64 data URIs, so the file
has no external references. The SVG carries the title `epam-ketcher-ssc`, which existing hosts use to
recognise client-rendered surface chemistry pictures.

## Shapes

The shape catalog lives in `public/catalog/surfaceChemistryShapes.json`, and the SVG files in
`public/polymerShapes/{basic,semantic}/`. They come from Chemotion ELN and are AGPL-licensed (see
[License](#license)). `npm run compact-shapes` scales the photos inside the shape files down to at most 500 px
(enough for the highest zoom on a high-DPI screen); `tests/build/shapeAssets.test.ts` keeps them there.
`npm run sync-templates -- <path-to-host-checkout>` copies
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

## Versions

The status bar shows the version of the editor, and its tooltip (and the About dialog) shows the build date and time in UTC. Hosts can read both
from `surfaceEditor.version`. Both numbers are in `package.json`:

| Field | Used by | Shown as |
|---|---|---|
| `devVersion` | `npm run dev`, `npm run build:dev` | `v0.1.0-dev`. It must stay below 1 (`0.x.y`); raise it by hand when you share a new development build. |
| `version` | `npm run build`, `npm run release`, `npm run build:site` | `v1.0.0`. It stays at 1.0.0 until the maintainers decide otherwise; tell production builds apart by their build date and time. |

A build stops if one of these numbers is outside its range. The version is not written to molfiles.

## Releases and demo

- **Demo:** `npm run build:site` builds a static demo into `site/` (demo page plus editor). It is not
  published automatically; serve the folder from any static host.
- **Release:** push a tag that matches `version` in `package.json` (`v1.0.0`, see [Versions](#versions)).
  `.github/workflows/release.yml` checks that the tag matches the version, runs the checks, builds the
  standalone zip and attaches `standalone.zip`, the versioned zip and `SHA256SUMS.txt` to a new GitHub
  release. The release text comes from `.github/release-notes/<tag>.md` if that file exists; otherwise
  GitHub generates it.

## License

The source code is licensed under the [MIT License](LICENSE). The shape images
(`public/polymerShapes/`) and the shape catalog (`public/catalog/surfaceChemistryShapes.json`) come from
[Chemotion ELN](https://github.com/ComPlat/chemotion_ELN) and are licensed under the
[GNU AGPL v3 or later](LICENSE-AGPL-3.0.txt). See [NOTICE](NOTICE). Release zips contain all three files.
