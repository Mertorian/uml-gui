# UML GUI — PlantUML Layout Editor

Drag your PlantUML boxes where *you* want them. The layout is stored inside the `.puml`
file as comments PlantUML ignores, so the file keeps working everywhere:

```plantuml
' @pos Customer 120 240
' @path "Customer->Order#0" 300,180 300,260
```

## Use

* Open a `.puml` file and click the **Open Layout Editor to the Side** button in the editor title bar
  (or run *UML GUI: Open Layout Editor to the Side*). Type in the normal editor on the left and arrange
  the boxes on the right. Both edit the same document, so undo, save and git work as usual.
* **Drag** boxes and packages. **Drag a line** to bend it, and **double-click** a bend to remove it.
  **Shift-drag** selects several boxes. **Alt** turns off snapping.
* Click a box and the cursor jumps to its line, or move the cursor in the code and the box gets selected.
* **PlantUML view** previews the export: the real PlantUML render with your layout applied.
* **Export…** writes SVG/PNG, either with PlantUML styling (needs PlantUML installed) or as the canvas shows it.

## Settings

* `umlgui.plantumlCommand`: for example `plantuml` or `java -jar /opt/plantuml.jar`
* `umlgui.plantumlJar`: path to `plantuml.jar` (used with `java -jar`)
