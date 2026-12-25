# Word Documents

Read `.docx`, `.docm`, `.dotx` and `.dotm` files in SOCode. Click a file to open it.

- **Pages** as Word laid them out, with headers, footers, page numbers, notes, tables, pictures,
  equations and the document's own fonts.
- **Changes** shows or hides tracked changes and comments. Click a comment's mark to read it.
- **Find** with ⌘F, also across differently formatted words.
- **Zoom** with ⌘+, ⌘− and ⌘0, by pinching, or to the width of the window. The document opens the
  same way the next time.
- Links inside the document jump to their place; for a web address you can copy it.
- When an agent or another app changes the file, the page follows and stays where you were.

## What it does not do

- It is for reading: nothing in the file is changed.
- Charts, diagrams and Windows pictures (`.emf`, `.wmf`) show a box in their place.
- Pages can differ a little from Word's when a font is not installed. A file that was never opened
  in Word breaks only at the page breaks typed into it.
- The older `.doc` format and files with a password do not open. Macros never run.

It works offline: the page can load nothing from the network.

## Building

`npm ci --ignore-scripts && npm run build` writes `editor/` and `THIRD_PARTY_NOTICES.txt`, then runs
the tests. `node ../../tools/editor-host.mjs . some.docx` shows the page in a browser.

Drawn with [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) (Apache-2.0). Bundled
software is listed in `THIRD_PARTY_NOTICES.txt`.
