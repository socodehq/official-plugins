// docx-preview as this plugin uses it, with the options build.mjs adds.
declare module 'docx-preview' {
  interface Style { id: string; target: string; linked?: string | null; isDefault?: boolean }
  export interface WordDocument {
    stylesPart?: { styles: Style[] } | null
    settingsPart?: { settings?: unknown } | null
    documentPart?: unknown
  }
  export function parseAsync(data: unknown, options: Record<string, unknown>): Promise<WordDocument>
  export function renderDocument(document: WordDocument, options: Record<string, unknown>): Promise<Node[]>
}
