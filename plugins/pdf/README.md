# PDF Viewer

Read PDF files in SOCode. Click a file to open it.

- **Find** text with ⌘F, with every match marked.
- **Pages and contents** in the side bar: thumbnails, and the document's own table of contents.
- **Zoom** with ⌘+, ⌘− or a pinch; ⌘0 fits the width. Rotate pages that were scanned sideways.
- **Select and copy** text, and type a page number (or a printed one such as `iv`) to go there.
- **Password-protected** documents ask for their password. It is not kept.
- A document opens **where you left it**, and stays there when another program writes it again, such
  as a LaTeX build.

## What it does not do

- It only reads: notes and forms show what they hold and cannot be changed.
- Links to the web are shown with a button that copies them; they do not open.
- Scripts inside documents never run.
- Files over 64 MB do not open.

It works offline: the page can load nothing from the network.

## Building

`npm ci --ignore-scripts && npm run build` writes `editor/` and `THIRD_PARTY_NOTICES.txt`, then runs
the tests. `node ../../tools/editor-host.mjs . some.pdf` shows the viewer in a browser.

It is built on [PDF.js](https://mozilla.github.io/pdf.js/). Bundled software is listed in
`THIRD_PARTY_NOTICES.txt`.
