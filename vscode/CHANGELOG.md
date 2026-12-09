# Changelog

## 0.3.0

### ER diagrams
- **Chen notation** (`@startchen`):
  - entities (weak = double box), relationships (identifying = double diamond)
  - nested and composite attributes (key, partial key, derived, multi-valued)
  - cardinalities `-1-` / `-(0,N)-`, total participation `=N=`
  - specialisation `->- d { … }` / `=>= U { … }` and subsets `-<-`
- **Chen auto-layout, textbook style:** entities in tidy rows with the "1" side above the "N" side, each
  relationship diamond between its two entities, long relationships in their own lane, and attributes
  fanned out around their owner, away from its lines. No line runs through an element it doesn't belong
  to. New attributes added to an arranged diagram fill the free space without moving anything.
- **Dragging an entity carries its attributes** (and theirs). Drag an attribute to move just that one.
- **Crow's foot (IE) notation:** `|o`, `||`, `}o` and `}|` arrow ends, for example `Customer ||--o{ Order`.
  The "one" side is laid out above the "many" side.
- The PlantUML-styled export handles both. With a PlantUML too old for `@startchen` (such as the jar
  bundled with the PlantUML extension), it says so clearly.

- **Forgiving Chen parsing:** files that mix in crow's-foot habits are still drawn as intended. That covers
  `*key` attributes, `--` separators (attributes above them become keys) and `relationship X` without braces.
  PlantUML itself rejects those lines, so they're marked, and a **"Fix Chen syntax"** button rewrites them
  into valid Chen while keeping your arrangement.
- **PlantUML view** shows PlantUML's own syntax errors with their line ("Syntax Error? on line 5"), and
  points to the fix when there is one.

### Smaller things
- Parallel lines between the same two elements now bow apart instead of shifting their ends.
- The layered layout (class diagrams too) reserves a lane for arrows that span several rows, so boxes no
  longer land on top of long arrows.
- Symbols in the middle of a line, such as the Chen subset ∪, turn with the line in PlantUML exports.

## 0.2.2

### PlantUML is found where you already have it
- **PlantUML view** and the styled export now also find the `plantuml.jar` **bundled with the PlantUML
  extension** (jebbs.plantuml and forks), and read its settings: `plantuml.jar`, `plantuml.java`,
  `plantuml.commandArgs`, `plantuml.jarArgs` and `plantuml.includepaths`. No `plantuml` on PATH needed.
- Falls back to `$JAVA_HOME` when `java` isn't on PATH.
- New settings: `umlgui.java`, and `umlgui.plantumlServer`, an optional PlantUML server used only when no
  local PlantUML works. Server rendering configured in the PlantUML extension is respected too.
- When PlantUML can't be started, the preview lists every place it looked and why each one failed, with
  a button to the settings. Details also go to the "UML GUI" output channel.
- The preview shows which PlantUML it used.

### Older PlantUML versions
- Works with PlantUML 1.2022–1.2024 (the jars the PlantUML extensions bundle), which tag their SVG
  differently from newer releases. Tested with 1.2022.14, 1.2024.3 and 1.2026.8.
- Exported SVGs from those versions are now valid UTF-8 files. They used to declare us-ascii.
- Titles are positioned correctly with older versions.

### Includes
- Diagram selectors (`!include file!1`, `file!ID`) now pick the right diagram, as documented and as PlantUML
  1.2024 does.

## 0.2.1

- README: install instructions for VSCodium and other Open VSX editors, and for VS Code (install the
  `.vsix` from GitHub Releases).
- README: the layout example uses the current arrow-key format (`Customer->Order`).

## 0.2.0

### Includes and the preprocessor
- `!include`, `!include_once`, `!include_many` and `!includesub` (with `!startsub`/`!endsub`), resolved
  relative to the including file, then the new `umlgui.includePaths` setting.
- Elements from included files appear on the canvas. Their positions are saved in the main file, so each
  diagram keeps its own layout.
- Double-click an included box to open the file and line it comes from. Edits to included files, even
  unsaved, update the canvas right away.
- `!define` macros (including ones with arguments and `!definelong`), `!$variables` and
  `!ifdef`/`!ifndef`/`!else`.
- `!procedure`, `!function`, loops, `!if` and the standard library (`<C4/…>` and others) are expanded with
  `plantuml -preproc` when PlantUML is installed.
- The status bar shows how many elements come from includes, and lists any include problems.
- PlantUML exports pass your include paths to PlantUML too.

### Fixes
- `(Use case)` and `:Actor:` shorthand declarations are recognised, including inside containers.
- Alias handling matches PlantUML: once something is declared `as X`, its display name refers to a new element.

## 0.1.3 (first public preview)

### Layout editor
- Opens next to the normal text editor (**Open Layout Editor to the Side**). Both edit the same file,
  so undo, save and git work as usual.
- Drag boxes and packages, drag arrows to bend them, double-click a bend to remove it, Shift-drag to box-select.
- Snapping to the grid and alignment guides. Hold `Alt` to move freely.
- Positions are saved as PlantUML comments (`' @pos …`), so the file stays valid PlantUML everywhere.
- Code and canvas stay in sync: click a box to highlight its line, or move the cursor in the code to select its box.

### Navigation
- Right-drag, middle-drag or Space-drag pans from anywhere, including on top of boxes.
- The wheel scrolls and Ctrl+wheel zooms, like VS Code's editors. A toolbar toggle switches to wheel-zoom.
- Minimap for diagrams bigger than the panel. The view also auto-scrolls when you drag a box to the edge.

### Export
- **PlantUML view** and **Export…** run real PlantUML (your themes and skinparams) and move its boxes to
  your saved positions.
- SVG and PNG export, either with PlantUML styling or exactly as the canvas shows it.

### Robustness
- Renaming an element keeps its position, including several renames at once. The status bar shows what was
  recovered and which saved positions no longer match anything.
- Reordering arrows keeps their bend points. They're keyed by endpoints and label, not by order.
- The canvas only redraws what changed: about 1–2 ms per drag frame even at 1,000 classes.
