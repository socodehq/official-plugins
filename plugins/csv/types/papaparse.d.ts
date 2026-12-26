declare module 'papaparse' {
  interface Result {
    data: string[][]
    meta: { delimiter: string }
  }
  const Papa: {
    parse(text: string, options?: { delimiter?: string; preview?: number }): Result
    unparse(rows: string[][], options?: { delimiter?: string; newline?: string }): string
  }
  export default Papa
}
