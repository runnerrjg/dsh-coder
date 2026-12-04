/**
 * Change list DOM checks.
 *
 * The strip above the composer lists the workspace's changed files with their
 * line deltas and offers accept / revert / review. These checks drive the real
 * component with React + jsdom: it only shows inside the code workbench, reads
 * the shared decoration store, labels rows from the Host's diff statistics, and
 * folds a checkpoint away when the user accepts it.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-changes', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/chat/ChangeList.tsx',
    '--outDir', '.test-build-changes',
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
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle']) {
  globalThis[key] = dom.window[key]
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { act } = React
const { createRoot } = await import('react-dom/client')
const { ChangeList } = await import(new URL('../.test-build-changes/chat/ChangeList.js', import.meta.url).href)
const { changesOf, checkpointsOf, dismissedOf } = await import(
  new URL('../.test-build-changes/store.js', import.meta.url).href
)

after(() => rmSync(out, { recursive: true, force: true }))

/** Minimal observable source. */
function source(value) {
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

/** Render the strip over one Session with a fixed decoration store. */
async function harness({ sessionId = 's1', panel = 'dsh-coder', rootPath = '/repo', files = {}, stats = {}, changes = {} } = {}) {
  changesOf(rootPath).set(new Map(Object.entries(changes)))
  const calls = { revert: [], open: [] }
  const runtime = {
    sessions: {
      list: source({ ids: [sessionId], byId: { [sessionId]: { id: sessionId, cwd: rootPath } } }),
    },
    files: {
      root: async () => rootPath,
      diffStat: async (_session, paths) => {
        const wanted = {}
        for (const path of paths) if (stats[path] !== undefined) wanted[path] = stats[path]
        return wanted
      },
      revert: async (_session, paths) => { calls.revert.push(paths); return paths },
      vcs: async () => ({ repository: true, changes: { ...files } }),
    },
  }
  const container = document.getElementById('root')
  container.replaceChildren()
  const reactRoot = createRoot(container)
  await act(async () => {
    reactRoot.render(React.createElement(ChangeList, {
      runtime,
      sessionId,
      activePanel: source({ activePanelId: panel }),
      panelId: 'dsh-coder',
    }))
  })
  await flush()
  const click = async (node) => {
    await act(async () => { node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
    await flush()
  }
  const waitStats = async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)) })
    await flush()
  }
  const unmount = async () => { await act(async () => { reactRoot.unmount() }) }
  return { container, calls, click, waitStats, unmount }
}

test('the strip stays hidden outside the code workbench', async () => {
  const h = await harness({ panel: 'other-panel', changes: { 'src/a.ts': 'modified' } })
  assert.equal(h.container.querySelector('.dc-changes'), null, 'the plain conversation keeps its composer alone')
  await h.unmount()
  changesOf('/repo').set(new Map())
})

test('it lists the changed files with their line deltas', async () => {
  const h = await harness({
    changes: { 'src/a.ts': 'modified', 'src/b.ts': 'added', 'src/c.ts': 'added' },
    stats: {
      'src/a.ts': { added: 12, deleted: 3 },
      'src/b.ts': { added: 5, deleted: 0 },
      'src/c.ts': { added: 7, deleted: 1 },
    },
  })

  assert.ok(h.container.querySelector('.dc-changes'), 'the strip renders inside code mode')
  assert.equal(h.container.querySelector('.dc-changes-count')?.textContent, '3 个文件')
  assert.equal(h.container.querySelector('.dc-changes-checkpoint')?.textContent, '检查点 1')
  assert.equal(h.container.querySelectorAll('.dc-changes-row').length, 3, 'one row per file')

  await h.waitStats()
  const rows = [...h.container.querySelectorAll('.dc-changes-row')]
  const first = rows[0]
  assert.equal(first?.querySelector('.dc-changes-name')?.textContent, 'a.ts', 'the largest delta sorts first')
  assert.equal(first?.querySelector('.dc-changes-added')?.textContent, '+12')
  assert.equal(first?.querySelector('.dc-changes-deleted')?.textContent, '-3')
  assert.match(first?.querySelector('.dc-changes-path')?.textContent ?? '', /\/repo\/src$/, 'the row shows where the file lives')

  for (const kind of ['keep', 'revert', 'review']) {
    assert.ok(h.container.querySelector(`.dc-changes-action[data-kind="${kind}"]`), `${kind} action missing`)
  }
  await h.unmount()
  changesOf('/repo').set(new Map())
})

test('accepting hides the list and counts a checkpoint', async () => {
  const h = await harness({
    sessionId: 'accept-session',
    changes: { 'src/a.ts': 'modified', 'src/b.ts': 'added' },
    stats: { 'src/a.ts': { added: 1, deleted: 0 } },
  })
  await h.waitStats()
  assert.equal(checkpointsOf('/repo').getSnapshot(), 0)

  await h.click(h.container.querySelector('.dc-changes-action[data-kind="keep"]'))
  assert.equal(h.container.querySelector('.dc-changes'), null, 'the accepted files leave the list')
  assert.equal(checkpointsOf('/repo').getSnapshot(), 1, 'the strip advances to the next checkpoint')
  assert.deepEqual([...dismissedOf('/repo').getSnapshot()].sort(), ['src/a.ts', 'src/b.ts'])
  await h.unmount()
  dismissedOf('/repo').set(new Set())
  changesOf('/repo').set(new Map())
  checkpointsOf('/repo').set(0)
})

test('reverting asks once, then restores the listed files', async () => {
  const h = await harness({
    sessionId: 'revert-session',
    changes: { 'src/a.ts': 'modified' },
    stats: { 'src/a.ts': { added: 2, deleted: 1 } },
  })
  await h.waitStats()
  const button = h.container.querySelector('.dc-changes-action[data-kind="revert"]')

  await h.click(button)
  assert.equal(button?.textContent, '确认撤销', 'the first click only asks for confirmation')
  assert.deepEqual(h.calls.revert, [])

  await h.click(button)
  assert.deepEqual(h.calls.revert, [['src/a.ts']], 'the second click reverts the row')
  assert.equal(h.container.querySelector('.dc-changes'), null, 'the list empties after the revert')
  await h.unmount()
  changesOf('/repo').set(new Map())
})
