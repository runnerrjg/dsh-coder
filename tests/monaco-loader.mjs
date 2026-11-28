/**
 * Module resolution hook for the editor DOM test.
 *
 * The editor column boots Monaco, which needs a browser worker. The test swaps
 * that one specifier for `monaco-mock.mjs` and leaves every other import alone.
 * `module.register` is used (not `registerHooks`) so the test also runs on the
 * Node versions this package still supports.
 */
const mockUrl = new URL('./monaco-mock.mjs', import.meta.url).href

export function resolve(specifier, context, nextResolve) {
  if (specifier === 'monaco-editor') return { url: mockUrl, shortCircuit: true }
  return nextResolve(specifier, context)
}
