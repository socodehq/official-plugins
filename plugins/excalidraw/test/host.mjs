// SOCode gives editor pages the document API of Orca's (`window.socode` and
// `window.orca` are one object), so Orca's mock host (MIT, vendored in
// ./orca-testing) stands in for it under the name the sources use.
export { mockEditorHost } from './orca-testing/orca-testing.mjs'

Object.defineProperty(globalThis, 'socode', { configurable: true, get: () => globalThis.orca })
