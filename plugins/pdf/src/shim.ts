// The viewer components look for the library here; this must run before they load.
import * as pdfjsLib from 'pdfjs-dist'

;(globalThis as { pdfjsLib?: unknown }).pdfjsLib = pdfjsLib
