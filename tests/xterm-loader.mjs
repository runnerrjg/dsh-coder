/**
 * Module resolution hook for the terminal DOM test.
 *
 * xterm needs a canvas and real layout, so the test swaps its two entry points
 * for `xterm-mock.mjs` and turns the stylesheet import into an empty module.
 * Everything else resolves normally.
 */
const mockUrl = new URL('./xterm-mock.mjs', import.meta.url).href
const emptyUrl = new URL('./empty-module.mjs', import.meta.url).href

export function resolve(specifier, context, nextResolve) {
  if (specifier === '@xterm/xterm' || specifier === '@xterm/addon-fit') {
    return { url: mockUrl, shortCircuit: true }
  }
  if (specifier.endsWith('xterm.css')) return { url: emptyUrl, shortCircuit: true }
  return nextResolve(specifier, context)
}
