/**
 * History dropdown DOM checks.
 *
 * The menu is the chat column's stand-in for the left sidebar's Session tree, so
 * what matters is that it lists the catalog, marks the Session the workbench
 * shows, and hands a pick back without reopening itself.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-history', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/chat/HistoryMenu.tsx',
    '--outDir', '.test-build-history',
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
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent']) {
  globalThis[key] = dom.window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { act } = React
const { createRoot } = await import('react-dom/client')
const { HistoryMenu } = await import(new URL('../.test-build-history/chat/HistoryMenu.js', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

const sessions = {
  ids: ['current', 'older', 'child'],
  byId: {
    current: { id: 'current', displayTitle: '当前这条', updatedAt: Date.now(), retainedBy: { mainView: 1 } },
    older: { id: 'older', displayTitle: '更早的一条', updatedAt: Date.parse('2026-11-20T10:00:00Z') },
    child: { id: 'child', displayTitle: '子代理', updatedAt: Date.now(), origin: 'subagent' },
  },
}

/** Render the menu over a fixed catalog. */
async function render(sessionId) {
  const opened = []
  const container = document.getElementById('root')
  container.replaceChildren()
  const reactRoot = createRoot(container)
  const useSessions = select => select(sessions)
  await act(async () => {
    reactRoot.render(React.createElement(HistoryMenu, { useSessions, sessionId, onOpen: id => opened.push(id) }))
  })
  const flush = async () => { await act(async () => { for (let tick = 0; tick < 3; tick += 1) await Promise.resolve() }) }
  return {
    opened,
    container,
    flush,
    /** Click one element synchronously inside act. */
    async click(element) {
      await act(async () => { element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
      await flush()
    },
    button() {
      return container.querySelector('button[aria-label="历史会话"]')
    },
    async unmount() {
      await act(async () => { reactRoot.unmount() })
    },
  }
}

test('the menu lists the catalog and marks the Session on screen', async () => {
  const view = await render('current')
  assert.equal(view.container.querySelector('.dc-menu'), null, 'closed until asked')

  await view.click(view.button())
  const rows = [...view.container.querySelectorAll('.dc-menu-item')]
  assert.equal(rows.length, 2, 'subagent children stay out of history')
  assert.match(rows[0].textContent, /当前这条/)
  assert.equal(rows[0].getAttribute('aria-checked'), 'true', 'the visible Session is marked')
  assert.equal(rows[1].getAttribute('aria-checked'), 'false')
  // `updatedAt` is epoch milliseconds on the Session list; the row shows it.
  assert.match(rows[1].querySelector('.dc-menu-hint')?.textContent ?? '', /^2026-11-20$/)
  assert.equal(view.button().getAttribute('aria-expanded'), 'true')

  await view.click(rows[1])
  assert.deepEqual(view.opened, ['older'], 'picking a row hands its id back')
  assert.equal(view.container.querySelector('.dc-menu'), null, 'and the menu closes')
  await view.unmount()
})

test('picking the Session already shown does not reopen it', async () => {
  const view = await render('current')
  await view.click(view.button())
  const rows = [...view.container.querySelectorAll('.dc-menu-item')]
  await view.click(rows[0])
  assert.deepEqual(view.opened, [], 'the current Session needs no navigation')
  assert.equal(view.container.querySelector('.dc-menu'), null)
  await view.unmount()
})

test('Escape and outside clicks close the menu', async () => {
  const view = await render('current')
  await view.click(view.button())
  await act(async () => {
    document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await view.flush()
  assert.equal(view.container.querySelector('.dc-menu'), null, 'Escape closes it')

  await view.click(view.button())
  await act(async () => {
    document.body.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }))
  })
  await view.flush()
  assert.equal(view.container.querySelector('.dc-menu'), null, 'a click elsewhere closes it')
  await view.unmount()
})

test('an empty catalog shows the empty state instead of a blank panel', async () => {
  const empty = { ids: [], byId: {} }
  const container = document.getElementById('root')
  container.replaceChildren()
  const reactRoot = createRoot(container)
  const useSessions = select => select(empty)
  await act(async () => {
    reactRoot.render(React.createElement(HistoryMenu, { useSessions, sessionId: undefined, onOpen: () => {} }))
  })
  const button = container.querySelector('button[aria-label="历史会话"]')
  await act(async () => { button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  assert.match(container.querySelector('.dc-history-empty')?.textContent ?? '', /还没有会话/)
  await act(async () => { reactRoot.unmount() })
})
