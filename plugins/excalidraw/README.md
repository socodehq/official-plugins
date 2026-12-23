# Excalidraw

Draw and edit `.excalidraw` diagrams in SOCode's editor with [Excalidraw](https://excalidraw.com)
0.18, and `.excalidraw.svg` and `.excalidraw.png` images that carry their drawing. Make one with
**New Excalidraw drawing** in the + menu.

- SOCode keeps the file: save with ⌘S. When an agent changes the file on disk, its change is merged
  with yours element by element.
- The canvas follows SOCode's light or dark theme until you pick one under **Theme** in the canvas
  menu.
- An `.excalidraw.svg` or `.excalidraw.png` file shows as a picture in Markdown and on the web, and
  opens here to edit. **Picture in this file** in the menu sets its scale, background and dark mode.
- An image without an embedded drawing does not open. Export it from Excalidraw with **Embed
  scene** on.

It works offline: the page can load nothing from the network.

## Building

`npm ci --ignore-scripts && npm run build` writes `editor/` and `THIRD_PARTY_NOTICES.txt`, then runs
the tests. The same lockfile gives the same files.

## Credits

Ported from the [Excalidraw plugin for Orca](https://github.com/stablyai/orca-plugins) (MIT), whose
first version was by Roughriver74. Bundled software and fonts are listed in
`THIRD_PARTY_NOTICES.txt`.
