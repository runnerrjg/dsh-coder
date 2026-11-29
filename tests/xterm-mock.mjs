/**
 * Minimal xterm stand-in for the terminal DOM test.
 *
 * The dock only needs an emulator that records what was written, where its
 * element was opened, and whether it was disposed — the real one would need a
 * canvas and a browser layout engine. `instances` lets a test assert that a
 * panel switch reused the same emulator instead of building a new one.
 */

/** Every emulator created by the module under test, oldest first. */
export const instances = []

export class Terminal {
  constructor(options = {}) {
    /** Options handed to the constructor, replaced on theme changes. */
    this.options = options
    this.rows = 24
    this.cols = 80
    /** Everything written into the emulator, snapshot included. */
    this.written = ''
    this.disposed = false
    /** Element the emulator was opened into. */
    this.element = null
    this.focused = false
    this.refreshed = 0
    this.dataHandlers = []
    this.resizeHandlers = []
    this.addons = []
    instances.push(this)
  }

  loadAddon(addon) {
    this.addons.push(addon)
    addon.terminal = this
  }

  open(element) {
    this.element = element
    const screen = document.createElement('div')
    screen.className = 'xterm-screen'
    element.appendChild(screen)
  }

  write(data) {
    this.written += data
    return Promise.resolve()
  }

  reset() {
    this.written = ''
  }

  refresh() {
    this.refreshed += 1
  }

  focus() {
    this.focused = true
  }

  dispose() {
    this.disposed = true
  }

  onData(handler) {
    this.dataHandlers.push(handler)
    return { dispose() {} }
  }

  onResize(handler) {
    this.resizeHandlers.push(handler)
    return { dispose() {} }
  }
}

export class FitAddon {
  constructor() {
    this.terminal = undefined
    this.fits = 0
  }

  fit() {
    this.fits += 1
  }
}
