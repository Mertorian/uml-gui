# Changelog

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
