# UML GUI

Write PlantUML, then **drag the boxes into place** yourself. The arrangement is saved *inside the
`.puml` file* as comment lines, so the file stays 100 % valid PlantUML:

```plantuml
' ── layout (UML GUI · drag boxes in the GUI to update; PlantUML ignores these) ──
' @pos Customer 120 240
' @path Customer->Order 300,180 300,260
@enduml
```

Plain PlantUML ignores those lines. UML GUI (web app, VS Code extension, CLI) reads them and puts
everything where you left it. The **PlantUML engine** goes further: it runs real PlantUML
(your themes and skinparams included) and moves *its* boxes to your positions, so exports look like
PlantUML but use your layout.

```
core/      parser · auto-layout · renderer · PlantUML post-processor (no DOM, runs anywhere)
web/       standalone browser app
vscode/    VS Code / VSCodium extension (canvas beside the normal text editor)
cli/       `umlgui render` for CI, docs pipelines, Makefiles …
scripts/   build.js (bundles core into every host) · gen-metrics.js (font metrics)
```

## Install

**VSCodium, Cursor, Windsurf, Gitpod, Theia** (anything using [Open VSX](https://open-vsx.org/extension/mertorian/uml-gui)):
search **UML GUI** in the Extensions panel, or run:

```bash
codium --install-extension mertorian.uml-gui
```

**VS Code:** UML GUI isn't on Microsoft's Marketplace, so install it from the `.vsix` file:

1. Download `uml-gui-<version>.vsix` from the [latest release](https://github.com/Mertorian/uml-gui/releases/latest).
2. In VS Code, open the Command Palette (`Ctrl+Shift+P`), run **Extensions: Install from VSIX…** and pick
   the file. Or from a terminal:
   ```bash
   code --install-extension uml-gui-<version>.vsix
   ```

VS Code won't auto-update a VSIX install, so grab the new file from Releases when a new version comes out.

## Build

```bash
npm install
npm run build
```

## Tests

```bash
npm test
```

This runs the parser, layout, rename-recovery and CLI tests, and runs every fixture in
`tests/fixtures/` plus the built-in examples through the full pipeline. The PlantUML-engine tests use
the real `plantuml` binary and are skipped if it isn't installed. To add a real-world diagram to the
corpus, drop a `.puml` file into `tests/fixtures/`.

## Performance

The canvas keeps one SVG element per box, arrow and package. A box is drawn once at its own origin
and moved with a `transform`. During a drag, only the moved boxes, the arrows touching them and the
packages around them are updated, at most once per animation frame. Code edits and selection changes
rebuild the markup as text, then touch only the DOM elements whose markup actually changed.

```bash
ELECTRON=electron npm run bench              # 300 classes
BENCH_N=1000 ELECTRON=electron npm run bench
```

The benchmark drags a box in a hidden Electron window and compares against the old full-redraw
approach. It also checks that bending, box-select and Escape still work, and fails if the
incrementally updated DOM differs at all from a full redraw or from a fresh reload of the saved code.
Typical results: about 1–2 ms per frame at both 300 and 1,000 classes, against roughly 110 ms and
390 ms for a full redraw.

## Includes and the preprocessor

`!include`, `!include_once`, `!include_many` and `!includesub` are resolved relative to the including
file, then in your include paths (`-I` for the CLI, the `umlgui.includePaths` setting in VS Code). Elements
from included files appear on the canvas, and their positions are saved in the **main** file, so every
diagram that includes a shared file keeps its own arrangement. A layout block inside an included file is
ignored. In VS Code, double-clicking an included box opens the file it comes from, and editing an included
file (even unsaved) updates the canvas.

`!define` macros, `!$variables` and `!ifdef`/`!ifndef` are handled by the built-in preprocessor. For
`!procedure`, `!function`, loops, `!if` expressions and the standard library (`!include <C4/…>`), UML GUI
runs `plantuml -preproc` when PlantUML is installed. The web app can't read other files, so it shows
includes as warnings.

A plain `!include` of the same file twice includes it twice, like PlantUML; use `!include_once` to
avoid that. Diagram selectors (`file!1`, `file!ID`) pick a diagram as documented, which is how PlantUML
1.2024 behaves. PlantUML 1.2026 ignores them.

## Renaming things

Positions are saved under element names (`' @pos Customer …`). If you rename `Customer` to `Client`,
UML GUI notices that one saved position no longer matches anything while one element has none, and
carries the position over. This also works for several renames at once, because it uses each entry's
place in the file. The status bar shows *"kept after rename"* until your next drag writes the new name
into the file. A position that matches nothing (for example, a deleted class) shows as *"unused"* and
is dropped on the next drag. Arrows are keyed `A->B`, or `A->B[label]` when there are several, so
reordering lines keeps their bend points.

## Web app

```bash
python3 -m http.server 8765 --directory web
```

Then open http://localhost:8765.

## VS Code / VSCodium

```bash
cd vscode && npm run package
```

```bash
code --install-extension vscode/uml-gui-0.1.0.vsix
```

(For VSCodium use `codium --install-extension …`.) Open a `.puml` file and click the
**Open Layout Editor to the Side** button in the editor title bar.

## CLI

```bash
node cli/bin/umlgui.js render diagram.puml -o diagram.svg        # PlantUML styling + your layout
node cli/bin/umlgui.js render diagram.puml -o diagram.png        # PNG (2×)
node cli/bin/umlgui.js render docs/*.puml --out build/diagrams   # batch
node cli/bin/umlgui.js render diagram.puml -e native             # UML GUI renderer, no Java needed
node cli/bin/umlgui.js info diagram.puml                         # what got parsed / pinned
```

The PlantUML engine works with PlantUML 1.2022 and newer. It understands both the current SVG tagging
and the older one used by the `plantuml.jar` bundled with the popular VS Code PlantUML extensions.
PlantUML is looked for in this order: `--plantuml`/`--jar` (or `$PLANTUML_CMD`/`$PLANTUML_JAR`),
`plantuml` on PATH, then the `plantuml.jar` bundled with a PlantUML extension in VS Code, VSCodium or
Cursor. `--server <url>` adds a PlantUML server as a last resort; your diagram text is sent there.

## Canvas controls

| Do this | To |
|---|---|
| Drag a box / package | Move it (packages move everything inside) |
| Drag a line | Add a bend point; double-click a bend to remove it |
| Select a line, then `Delete` | Straighten it |
| Shift-drag on empty canvas | Box-select; then drag/arrow-key the selection |
| Hold `Alt` while dragging | Disable grid snap + alignment guides |
| Click a box / double-click a box | Select its code line / jump to it |
| **Auto-layout** | Drop all saved positions and re-arrange |

## ER diagrams

**Crow's foot (IE) notation** works inside normal diagrams: `entity` boxes with the ER arrow ends
`|o`, `||`, `}o` and `}|`, for example `Customer ||--o{ Order`. Auto-layout puts the "one" side above the
"many" side.

**Chen notation** (`@startchen … @endchen`, PlantUML's own syntax) is supported completely:
- entities (`<<weak>>` gives a double box)
- relationships (`<<identifying>>` gives a double diamond)
- nested attributes: `<<key>>` underlined, `<<partial-key>>` dashed underline, `<<derived>>` dashed,
  `<<multi>>` double ellipse, plus composite attributes
- cardinalities `-1-`, `-N-`, `-(0,N)-`, and total participation `=N=` (thick line)
- specialisation `->- d { … }` / `=>= U { … }` and subsets `-<-`

Chen diagrams get their own auto-layout, in textbook style:
- entities sit in rows, with the **"1" side above the "N" side**
- each relationship diamond sits **between its two entities**, and long relationships get their own lane
- attributes **fan out around their owner**, away from its lines
- no line runs through an element it doesn't belong to

So you start from a clean picture. Dragging an entity carries its attributes along; drag an attribute to move just that one.
If a Chen file mixes in crow's-foot habits (`*key`, `--` separators, `relationship X` without braces),
UML GUI still draws what you meant, marks those lines (PlantUML rejects them), and offers a
**Fix Chen syntax** button that rewrites them into valid Chen without losing your layout.
The PlantUML-styled export needs a PlantUML recent enough to know `@startchen`. The 1.2024 jar bundled
with the PlantUML extension doesn't, and UML GUI says so.

## Supported PlantUML

Class-style diagrams (`class`, `abstract`, `interface`, `enum`, … with members, visibility, stereotypes,
generics, `extends`/`implements`), use-case (`actor`, `usecase`, `(Name)`, `:Name:`), component /
deployment (`component`, `database`, `node`, `cloud`, `queue`, …), containers (`package`, `rectangle`,
`node`, … with `{ }`), all common arrows plus crow's-foot ER ends, Chen ER diagrams (`@startchen`), multiplicities, labels, colours, notes,
`left to right direction`, `hide empty members`, and includes, macros and variables (see above). Lines it doesn't understand are underlined and left
untouched. Sequence/activity/state diagrams aren't supported.
