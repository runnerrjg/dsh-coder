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
const { dockFor, disposeDock } = await import(new URL('../.test-build-terminal/terminal/dock.js', import.meta.url).href)
// The live mock module the resolution hook hands to the dock.
const { instances } = await import(new URL('./xterm-mock.mjs', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

/**
 * Mount the dock over a stub terminal Remote.
 * @param sessionId - Session the workbench shows.
 * @param rootPath - workspace root it shows; the dock is keyed by it.
 * @returns the drivers a test needs.
 */
function harness(sessionId, rootPath = `/repo/${sessionId}`) {
  const calls = { create: [], close: [], send: [], dispose: 0, sessions: [] }
  // One attachment stream per shell; `release` ends it when the dock disposes.
  const handles = []
  const runtime = {
    remote: {
      terminal: {
        environment: async () => ({ ok: true, value: { maxCols: 200, maxRows: 60 } }),
        create: async (session, request) => {
          calls.create.push(request)
          calls.sessions.push(session)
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
  let shownRoot = rootPath
  const element = () => React.createElement(TerminalPane, {
    runtime,
    sessionId,
    rootPath: shownRoot,
    height: 200,
    cwd: undefined,
    onError: message => { throw new Error(message) },
    onClose: () => {},
  })
  return {
    calls,
    handles,
    container,
    flush,
    async render() {
      container.replaceChildren()
      reactRoot = createRoot(container)
      const root = reactRoot
      await act(async () => { root.render(element()) })
      await flush()
    },
    /** Re-render with the workspace root the workbench resolved meanwhile. */
    async resolveRoot(next) {
      shownRoot = next
      const root = reactRoot
      assert.ok(root !== undefined, 'a mounted dock is needed to resolve a root')
      await act(async () => { root.render(element()) })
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
  disposeDock(`/repo/${session}`)
})

test('a new chat in the same workspace reuses the shells', async () => {
  const before = instances.length
  const first = harness('chat-one', '/repo/shared')
  await first.render()
  assert.equal(first.calls.create.length, 1)
  const term = instances.at(-1)
  await first.unmount()

  // What 新建会话 does: a new Session, same folder. The dock belongs to the
  // folder, so the shell — and its scrollback — must survive the switch.
  const second = harness('chat-two', '/repo/shared')
  await second.render()
  assert.equal(second.calls.create.length, 0, 'the new chat does not open a second shell')
  assert.equal(instances.length - before, 1, 'the same emulator is shown again')
  assert.match(term.written, /prompt\$ /, 'its scrollback came along')
  assert.equal(second.container.querySelectorAll('.dc-terminal-tab').length, 1)
  assert.ok(second.container.querySelector('.dc-term-xterm') !== null)

  // A shell opened from the new chat is owned by it, while the shared one keeps
  // the Session that started it.
  second.calls.sessions.length = 0
  const add = second.container.querySelector('button[aria-label="新建终端"]')
  assert.ok(add, 'the dock offers a new terminal')
  await act(async () => { add.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await second.flush()
  assert.deepEqual(second.calls.sessions, ['chat-two'], 'the asking Session owns the new shell')
  assert.equal(second.container.querySelectorAll('.dc-terminal-tab').length, 2)

  await second.unmount()
  disposeDock('/repo/shared')
})

test('another workspace gets its own dock', async () => {
  const first = harness('term-a', '/repo/a')
  await first.render()
  const termA = instances.at(-1)
  await first.unmount()

  const second = harness('term-b', '/repo/b')
  await second.render()
  const termB = instances.at(-1)
  assert.notEqual(termA, termB, 'a different folder opens its own emulator')
  assert.equal(second.calls.create.length, 1)
  assert.equal(termA.disposed, false, 'the first workspace keeps its shell while away')

  assert.equal(dockFor('term-a', '/repo/a').live.size, 1, 'each workspace remembers its own tabs')
  assert.equal(dockFor('term-b', '/repo/b').live.size, 1)

  await second.unmount()
  disposeDock('/repo/a')
  disposeDock('/repo/b')
})

test('a workspace root arriving later keeps the shells and re-homes the dock', async () => {
  // The workbench may open before it resolved the root; the dock starts keyed by
  // the Session, then adopts the root so a new chat in that folder joins it.
  const first = harness('late-one', '')
  await first.render()
  assert.equal(first.calls.create.length, 1)
  const term = instances.at(-1)
  await first.resolveRoot('/repo/late')
  assert.equal(first.calls.create.length, 1, 'resolving the root does not open another shell')
  assert.ok(first.container.querySelector('.dc-term-xterm') !== null, 'the shell stays on screen')
  await first.unmount()

  const second = harness('late-two', '/repo/late')
  await second.render()
  assert.equal(second.calls.create.length, 0, 'the shell from before the root was known is still the workspace shell')
  assert.match(term.written, /prompt\$ /)

  await second.unmount()
  disposeDock('/repo/late')
})

test('a root that resolves to another workspace hands the chat its own dock', async () => {
  const other = harness('chat-a', '/repo/one')
  await other.render()
  const termOne = instances.at(-1)
  await other.unmount()

  // Root unknown at mount, so the dock on screen is borrowed; the root then
  // turns out to belong to a different workspace.
  const fresh = harness('chat-b', '')
  await fresh.render()
  assert.equal(fresh.calls.create.length, 0, 'an unknown root continues what is on screen')
  await fresh.resolveRoot('/repo/two')
  assert.equal(fresh.calls.create.length, 1, 'a different workspace opens its own shell')
  assert.notEqual(instances.at(-1), termOne)
  assert.equal(termOne.disposed, false, 'the first workspace keeps its shell')

  await fresh.unmount()
  disposeDock('/repo/one')
  disposeDock('/repo/two')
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
  disposeDock(`/repo/${session}`)
})
