/**
 * Terminal dock DOM checks.
 *
 * The dock is the one surface whose state must outlive its component: leaving
 * code mode for the Agent unmounts the workbench, and a shell that died with it
 * came back looking freshly released. These tests render the dock, unmount it
 * the way a panel switch does, and render it again over the same Session.
 *
 * xterm is replaced by `xterm-mock.mjs` through the resolution hook in
 * `xterm-loader.mjs`; the dock only needs an emulator it can open, write to and
 * dispose.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { register } from 'node:module'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

register(new URL('./xterm-loader.mjs', import.meta.url).href)

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-terminal', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/terminal/TerminalPane.tsx',
    '--outDir', '.test-build-terminal',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--jsx', 'react-jsx',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'MutationObserver', 'getComputedStyle']) {
  globalThis[key] = dom.window[key]
}
globalThis.requestAnimationFrame = callback => setTimeout(() => callback(Date.now()), 0)
globalThis.cancelAnimationFrame = handle => clearTimeout(handle)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { act } = React
const { createRoot } = await import('react-dom/client')
const { TerminalPane } = await import(new URL('../.test-build-terminal/terminal/TerminalPane.js', import.meta.url).href)
const { dockOf, disposeDock } = await import(new URL('../.test-build-terminal/terminal/dock.js', import.meta.url).href)
// The live mock module the resolution hook hands to the dock.
const { instances } = await import(new URL('./xterm-mock.mjs', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

/**
 * Mount the dock over a stub terminal Remote.
 * @param sessionId - Session whose dock the component should use.
 * @returns the drivers a test needs.
 */
function harness(sessionId) {
  const calls = { create: [], close: [], send: [], dispose: 0 }
  // One attachment stream per shell; `release` ends it when the dock disposes.
  const handles = []
  const runtime = {
    remote: {
      terminal: {
        environment: async () => ({ ok: true, value: { maxCols: 200, maxRows: 60 } }),
        create: async (_session, request) => {
          calls.create.push(request)
          return { ok: true, value: { id: request.id, title: '' } }
        },
        close: async (_session, id) => {
          calls.close.push(id)
          return { ok: true, value: {} }
        },
        attach: () => {
          let release
          const waiting = new Promise((resolve) => { release = resolve })
          const handle = {
            released: false,
            send(item) { calls.send.push(item) },
            dispose() {
              calls.dispose += 1
              handle.released = true
              release()
            },
            async *[Symbol.asyncIterator]() {
              yield { type: 'snapshot', sequence: 0, screen: 'prompt$ ', info: { title: 'zsh', writable: true }, writable: true }
              await waiting
            },
          }
          handles.push(handle)
          return handle
        },
      },
    },
  }

  const container = document.getElementById('root')
  const flush = async () => {
    await act(async () => { for (let tick = 0; tick < 4; tick += 1) await Promise.resolve() })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }
  // A panel switch tears the workbench down and builds a new one, so each
  // render gets its own root, the way the host slot would.
  let reactRoot
  return {
    calls,
    handles,
    container,
    flush,
    async render() {
      container.replaceChildren()
      reactRoot = createRoot(container)
      const root = reactRoot
      await act(async () => {
        root.render(React.createElement(TerminalPane, {
          runtime,
          sessionId,
          height: 200,
          cwd: undefined,
          onError: message => { throw new Error(message) },
          onClose: () => {},
        }))
      })
      await flush()
    },
    async unmount() {
      const root = reactRoot
      reactRoot = undefined
      if (root !== undefined) await act(async () => { root.unmount() })
    },
  }
}

test('a panel switch keeps the shell attached instead of starting a new one', async () => {
  const session = 'term-keep'
  const before = instances.length
  const h = harness(session)
  await h.render()

  assert.equal(h.calls.create.length, 1, 'the dock opens one shell on first mount')
  const term = instances.at(-1)
  assert.equal(instances.length - before, 1, 'one emulator serves the session')
  assert.match(term.written, /prompt\$ /, 'the snapshot landed in the emulator')
  assert.equal(h.container.querySelectorAll('.dc-terminal-tab').length, 1)

  // What switching to the Agent does: the whole workbench unmounts.
  await h.unmount()
  assert.equal(term.disposed, false, 'the emulator survives the panel switch')
  assert.equal(h.calls.dispose, 0, 'the attachment stream stays open')
  assert.deepEqual(h.calls.close, [], 'the shell is not closed on the Host')

  await h.render()
  assert.equal(h.calls.create.length, 1, 'coming back reuses the shell instead of opening a second one')
  assert.equal(instances.length - before, 1, 'no second emulator was built')
  assert.equal(h.container.querySelectorAll('.dc-terminal-tab').length, 1, 'the tab is still listed')
  assert.match(term.written, /prompt\$ /, 'the scrollback is still there')
  assert.ok(h.container.querySelector('.dc-term-xterm') !== null, 'the emulator element was mounted back into the pane')
  assert.ok(term.refreshed > 0, 'the re-attached emulator repaints from its buffer')

  await h.unmount()
  disposeDock(session)
})

test('closing a tab ends its shell, and the next visit starts clean', async () => {
  const session = 'term-close'
  const h = harness(session)
  await h.render()
  const term = instances.at(-1)

  const close = h.container.querySelector('.dc-terminal-tab-close')
  assert.ok(close, 'the tab strip carries a close action')
  await act(async () => { close.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await h.flush()

  assert.equal(term.disposed, true, 'an explicit close disposes the emulator')
  assert.equal(h.calls.close.length, 1, 'and closes the shell on the Host')
  assert.equal(h.container.querySelectorAll('.dc-terminal-tab').length, 0)
  assert.ok(h.container.querySelector('.dc-terminal-empty'), 'the empty state explains what to do')

  await h.unmount()
  disposeDock(session)
})

test('a different session gets its own dock', async () => {
  const first = harness('term-a')
  await first.render()
  const termA = instances.at(-1)
  await first.unmount()

  const second = harness('term-b')
  await second.render()
  const termB = instances.at(-1)
  assert.notEqual(termA, termB, 'a second session opens its own emulator')
  assert.equal(second.calls.create.length, 1)
  assert.equal(termA.disposed, false, 'the first session keeps its shell while away')

  assert.equal(dockOf('term-a').live.size, 1, 'each session remembers its own tabs')
  assert.equal(dockOf('term-b').live.size, 1)

  await second.unmount()
  disposeDock('term-a')
  disposeDock('term-b')
})
