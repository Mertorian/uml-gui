# Changelog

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
