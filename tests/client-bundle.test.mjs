#!/usr/bin/env node
/**
 * Smoke test for the built client bundle without a dsh host.
 *
 * It reproduces the loader contract (`window.__ModuleLoader__.load`), stubs the
 * platform modules, evaluates the artifact and checks that applying it
 * registers the panel, its session-scoped child and the header entry.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import { JSDOM } from 'jsdom'

const requireFromHere = createRequire(import.meta.url)
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://127.0.0.1:3080/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.self = dom.window
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Element = dom.window.Element
globalThis.Node = dom.window.Node
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window)
globalThis.localStorage = dom.window.localStorage
globalThis.MutationObserver = dom.window.MutationObserver
for (const name of Object.getOwnPropertyNames(dom.window)) {
  if (name in globalThis) continue
  const descriptor = Object.getOwnPropertyDescriptor(dom.window, name)
  if (descriptor === undefined || descriptor.get !== undefined) continue
  try { globalThis[name] = dom.window[name] } catch { /* non-writable: fine */ }
}
globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0)
globalThis.cancelAnimationFrame = (handle) => clearTimeout(handle)
globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
globalThis.Worker = class { postMessage() {} terminate() {} }
globalThis.URL.createObjectURL = () => 'blob:mock'
// Monaco probes the host object for worker capabilities; Node's globalThis
// answers `postMessage` in some versions, so mirror the window's listener API.
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window)
globalThis.removeEventListener = dom.window.removeEventListener.bind(dom.window)
globalThis.dispatchEvent = dom.window.dispatchEvent.bind(dom.window)

for (const name of ['customElements', 'sessionStorage', 'location', 'history', 'screen']) {
  Object.defineProperty(globalThis, name, { value: dom.window[name], configurable: true })
}
globalThis.innerWidth = 1280
globalThis.innerHeight = 800
globalThis.devicePixelRatio = 1

let loaded
globalThis.window.__ModuleLoader__ = {
  load(definition) { loaded = definition },
}

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
vm.runInThisContext(source, { filename: 'client.js' })

assert.ok(loaded, 'the bundle must register itself through window.__ModuleLoader__')
assert.equal(loaded.id, 'dsh-coder')

const react = requireFromHere('react')
const platform = {
  react,
  'react/jsx-runtime': requireFromHere('react/jsx-runtime'),
  'react-dom': requireFromHere('react-dom'),
  // The header entry reuses the product's button and tooltip atoms; the smoke
  // test only needs them to exist as components.
  '@deepseek-ai/dsh-client-ui-primitives': {
    Button: props => react.createElement('button', props),
    Tooltip: props => props.children,
  },
}
const moduleExports = loaded.factory((specifier) => {
  const value = platform[specifier]
  assert.ok(value !== undefined, `unexpected external module: ${specifier}`)
  return value
})

assert.equal(moduleExports.name, 'dsh-coder')
assert.equal(typeof moduleExports.apply, 'function')
assert.deepEqual([...moduleExports.inject].sort(), [
  'layout', 'remote', 'remote.session', 'remote.terminal', 'remote.workspaceFiles', 'sessions', 'slots',
])

const registrations = []
const injected = []
const ctx = {
  slots: {
    register(options) { registrations.push(options); return () => {} },
    inject(key, install) {
      injected.push(key)
      const disposers = install()
      for (const dispose of disposers) assert.equal(typeof dispose, 'function')
      return () => {}
    },
  },
  layout: { selectPanel() {}, toggleSidebar() {} },
  sessions: { list: { getSnapshot: () => ({ ids: [], byId: {} }), subscribe: () => () => {} }, retain: () => ({ release() {} }) },
  remote: { workspaceFiles: {}, terminal: {}, $stream: () => ({ dispose: async () => {} }) },
  get: () => undefined,
  effect: (install) => install() ?? (() => {}),
}

moduleExports.apply(ctx)

assert.ok(document.querySelector('style[data-dsh-coder-workbench]'), 'the workbench stylesheet must be installed')
// The Coder Settings dialog ships inside the same bundle: its shell styles and
// the private settings route are the two things a missing module would drop.
assert.ok(document.querySelector('style[data-dsh-coder-workbench]').textContent.includes('.dc-set-dialog'),
  'the settings dialog stylesheet must be part of the bundle')
assert.ok(source.includes('coder-get'), 'the settings API op must be in the bundle')
assert.ok((globalThis.__dshCoderCss?.length ?? 0) > 30, 'Monaco and xterm stylesheets must be collected by the build')
assert.ok(globalThis.__dshCoderCss.some(text => text.includes('.xterm-screen')), 'xterm stylesheet must be inlined')
const panel = registrations.find(options => options.name === 'main')
assert.ok(panel, 'the code panel must be registered into the main slot')
assert.equal(panel.key, 'dsh-coder')
assert.deepEqual(panel.children['dsh-coder.workspace'], { kind: 'single', scope: 'session' })
const workspace = registrations.find(options => options.name === 'dsh-coder.workspace')
assert.ok(workspace, 'the session-scoped workspace slot must exist')
const entry = registrations.find(options => options.name === 'conversation.session.header.utilities')
assert.ok(entry, 'the code-mode entry must be a Conversation header utility, not a sidebar row')
assert.equal(entry.id, 'dsh-coder')
assert.equal(registrations.some(options => options.name === 'sidebar.panellist'), false, 'the left sidebar must not carry an entry')
// A blank Session hides the header's utilities and global panels render no
// header at all, so the window chrome keeps the pinned seat at the top-right.
const shellEntry = registrations.find(options => options.name === 'shell.overlay')
assert.ok(shellEntry, 'the window chrome must carry the pinned code-mode entry')
assert.equal(shellEntry.id, 'dsh-coder.shell')
assert.equal(registrations.some(options => options.name === 'conversation.hero.options'), false,
  'the Hero row must not carry a second entry')
// The change list lives in the composer's dock, directly above the input, and
// is scoped to the workbench panel by the component itself.
const changeList = registrations.find(options => options.name === 'conversation.input.dock')
assert.ok(changeList, 'the change list must dock above the composer')
assert.equal(changeList.id, 'dsh-coder.changes')
assert.equal(changeList.order, 10)
// Under each closing answer: the files that answer wrote, with their line
// deltas and a way into the editor's review.
const turnChanges = registrations.find(options => options.name === 'conversation.chat.turnTail')
assert.ok(turnChanges, 'the per-turn change card must sit in the Chat turn tail')
assert.equal(turnChanges.id, 'dsh-coder.turnChanges')
assert.deepEqual(injected.sort(), [
  'conversation.chat.turnTail', 'conversation.input.dock', 'conversation.session.header.utilities', 'main', 'shell.overlay',
])

process.stdout.write('client bundle smoke test passed\n')
