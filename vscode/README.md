# UML GUI — PlantUML Layout Editor

Drag your PlantUML boxes where *you* want them. The layout is stored inside the `.puml`
file as comments PlantUML ignores, so the file keeps working everywhere:

```plantuml
' @pos Customer 120 240
' @path Customer->Order 300,180 300,260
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

## Use

* Open a `.puml` file and click the **Open Layout Editor to the Side** button in the editor title bar
  (or run *UML GUI: Open Layout Editor to the Side*). Type in the normal editor on the left and arrange
  the boxes on the right. Both edit the same document, so undo, save and git work as usual.
* **Drag** boxes and packages. **Drag a line** to bend it, and **double-click** a bend to remove it.
  **Shift-drag** selects several boxes. **Alt** turns off snapping.
* Click a box and the cursor jumps to its line, or move the cursor in the code and the box gets selected.
* **PlantUML view** previews the export: the real PlantUML render with your layout applied.
* **Export…** writes SVG/PNG, either with PlantUML styling (needs PlantUML installed) or as the canvas shows it.

## ER diagrams

Crow's-foot ER notation (`Customer ||--o{ Order`) and Chen diagrams (`@startchen`) are supported. In
Chen diagrams the attributes fan out neatly around their entity or relationship, and dragging an entity
carries its attributes along.

## Includes

`!include` and `!includesub` files are resolved and their elements show up on the canvas. Their positions
are saved in the file you're editing. Double-click an included box to open its file, and edits to an
included file show up immediately. Macros and variables are expanded. Procedures, the standard library
(C4 and others) and other advanced preprocessor features are expanded through PlantUML when it's installed.

## PlantUML

**PlantUML view** and the styled export need PlantUML, which runs on Java. UML GUI finds it in the following order:
1. the UML GUI settings below,
2. the PlantUML extension's own settings (`plantuml.jar`, `plantuml.java`, `plantuml.includepaths`),
3. `plantuml` on your PATH,
4. the `plantuml.jar` that comes **bundled with the PlantUML extension** (jebbs.plantuml and forks).

So if you already use the PlantUML extension's preview with local rendering, UML GUI works without any
setup. If nothing is found, the preview lists what was tried and why each attempt failed. A PlantUML server is
only used if you configure one (here, or by setting the PlantUML extension to server rendering).

## Settings

* `umlgui.plantumlCommand`: for example `plantuml` or `java -jar /opt/plantuml.jar`
* `umlgui.plantumlJar`: path to `plantuml.jar` (used with `java -jar`)
* `umlgui.java`: Java executable (default: the PlantUML extension's `plantuml.java`, then `java`, then `$JAVA_HOME`)
* `umlgui.plantumlServer`: PlantUML server URL, used only if no local PlantUML works
* `umlgui.includePaths`: extra folders to search for `!include` files
