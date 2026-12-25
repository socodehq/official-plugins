# Spreadsheet

Open and edit `.xlsx`, `.xlsm` and `.ods` workbooks in SOCode. Click a file to open it; save with ⌘S.

- **Edit** cells in the grid or in the bar above it. Around 130 functions calculate as you type,
  among them `SUMIFS`, `VLOOKUP`, `XLOOKUP`, `INDEX` and the date functions. While you type a
  formula, click cells to put them in it.
- **Copy and paste** between sheets and other apps; ⌘D and ⌃R fill down and right.
- **Insert and delete** rows and columns from the right-click menu; formulas follow.
- **Find** with ⌘F, go to a cell by typing its address, zoom with ⌘+ and ⌘−.
- **Your file stays as it was** apart from the cells you change: styles, charts, pivot tables,
  macros and everything else in it are written back byte for byte.
- When an agent or another app changes the file on disk, the sheet follows, and your unsaved edits
  are kept or offered back.

## What it does not do

- `.xls` and `.xlsb` files open to read only.
- Charts, pictures and conditional formatting are kept in the file but not drawn.
- Cells cannot be styled, sheets cannot be added, renamed or removed, and a column you make wider
  is wider only while the file is open.
- Rows and columns cannot be inserted on sheets where a table, a chart or a picture would end up in
  the wrong place. The editor says so.
- A formula with a function it does not know keeps its last result and gets a small mark; Excel
  calculates it when it opens the file.

It works offline: the page can load nothing from the network.

## Building

`npm ci --ignore-scripts && npm run build` writes `editor/` and `THIRD_PARTY_NOTICES.txt`, then runs
the tests. `node ../../tools/editor-host.mjs . some.xlsx` shows the editor in a browser.

Bundled software is listed in `THIRD_PARTY_NOTICES.txt`.
