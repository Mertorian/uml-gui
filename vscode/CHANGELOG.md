# Changelog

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
