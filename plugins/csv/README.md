# CSV Editor

Open and edit `.csv` and `.tsv` files as a table in SOCode. Click a file to open it; save with ⌘S.

- **Edit** cells in the table or in the bar above it; ⌥↩ starts a new line in a cell. Type in the
  row or column marked `+` to add one.
- **Your file stays as it was** apart from the cells you change: quotes, spaces, line ends and
  numbers such as `00123` are kept, so a diff shows your edit and nothing else.
- **Sort** with the arrow in a column's heading and **filter** with the box at the top right, or
  right-click a cell and choose "Show only". Both change what you see, not the file.
- **Insert and delete** rows and columns from the right-click menu, fill down with ⌘D, undo with ⌘Z.
- **Copy and paste** to and from spreadsheets. Select cells to see their count, sum and average.
- **Find** with ⌘F, and go to a cell by typing its address.
- Commas, semicolons, tabs and pipes are told apart by themselves, and so are UTF-8, UTF-16 and older
  Windows encodings; both can be changed at the bottom.

## What it does not do

- Formulas are shown as text. The Spreadsheet plugin calculates, in workbooks.
- Rows cannot be inserted while the table is sorted or filtered.
- Files over 64 MB do not open.
- The file opens as a table only, without a Source view, while this plugin is on.

It works offline: the page can load nothing from the network.

## Building

`npm ci --ignore-scripts && npm run build` writes `editor/` and `THIRD_PARTY_NOTICES.txt`, then runs
the tests. `node ../../tools/editor-host.mjs . some.csv` shows the editor in a browser.

Bundled software is listed in `THIRD_PARTY_NOTICES.txt`.
