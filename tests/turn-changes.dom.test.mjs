/**
 * Per-Turn change card checks.
 *
 * The card under a closing answer names the files that answer wrote. Its paths
 * come from the Turn's own tool rows, the Kind and the line deltas from the
 * Host's mutation record, and a row click opens the editor's review through the
 * workbench's transcript opener. These checks drive the real component with
 * React + jsdom, plus the argument readers the card is built on.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-turn-changes', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/chat/TurnChanges.tsx',
    '--outDir', '.test-build-turn-changes',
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
const { TurnChanges } = await import(new URL('../.test-build-turn-changes/chat/TurnChanges.js', import.meta.url).href)
const { mutationTargets, parseTurnChanges, turnChangeSignature, workspaceRelative } = await import(
  new URL('../.test-build-turn-changes/chat/turnMutations.js', import.meta.url).href
)
const { changesOf, lineCountsOf, provideTranscriptOpener } = await import(
  new URL('../.test-build-turn-changes/store.js', import.meta.url).href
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

/** A settled tool row, the shape the Chat snapshot publishes for one call. */
function toolRow(name, args, meta) {
  return {
    kind: 'tool-call',
    data: {
      root: {
        name,
        call: { name, argsRaw: JSON.stringify(args) },
        isError: false,
        ...meta === undefined ? {} : { meta },
      },
    },
  }
}

/** A Chat snapshot whose Turn 1 holds the given tool rows. */
function snapshotOf(rows) {
  const nodes = new Map(rows.map((row, index) => [`k${index}`, row]))
  return {
    locations: { getTurn: turn => (turn === 1 ? [...nodes.keys()] : []) },
    nodes: { get: key => nodes.get(key) },
  }
}

/**
 * Render the card over one Session and one Chat snapshot.
 * @param options - panel, Turn rows, decoration store and diff statistics.
 * @returns the container, the opener spy and the interaction helpers.
 */
async function harness({
  sessionId = 's1', panel = 'dsh-coder', rootPath = '/repo', turn = 1,
  rows = [], changes = {}, counts = {}, stats = {},
} = {}) {
  changesOf(rootPath).set(new Map(Object.entries(changes)))
  const lineCounts = new Map()
  for (const [path, count] of Object.entries(counts)) lineCounts.set(path, count)
  lineCountsOf(rootPath).set(lineCounts)
  const opened = []
  provideTranscriptOpener(sessionId, path => { opened.push(path) })
  const snapshot = snapshotOf(rows)
  const runtime = {
    sessions: { list: source({ ids: [sessionId], byId: { [sessionId]: { id: sessionId, cwd: rootPath } } }) },
    files: {
      root: async () => rootPath,
      diffStat: async (_session, paths) => {
        const wanted = {}
        for (const path of paths) if (stats[path] !== undefined) wanted[path] = stats[path]
        return wanted
      },
    },
  }
  const container = document.getElementById('root')
  container.replaceChildren()
  const reactRoot = createRoot(container)
  await act(async () => {
    reactRoot.render(React.createElement(TurnChanges, {
      runtime,
      sessionId,
      // The turn tail hands over the Turn location, not a bare index.
      turn: { turn },
      // The framework hands every session slot a selector hook over the Chat
      // snapshot; the card only reads the Turn it was given.
      useChat: select => select(snapshot),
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
  const unmount = async () => {
    await act(async () => { reactRoot.unmount() })
    provideTranscriptOpener(sessionId, () => {})()
  }
  return { container, opened, snapshot, click, waitStats, unmount }
}

/** Reset the module-level stores a case wrote to. */
function reset(scope = '/repo') {
  changesOf(scope).set(new Map())
  lineCountsOf(scope).set(new Map())
}

test('the argument readers name the files each mutation call writes', () => {
  assert.deepEqual(
    mutationTargets('write', JSON.stringify({ file_path: 'src/a.c', content: 'x' })),
    [{ path: 'src/a.c' }],
    'a write names its target without claiming whether the file existed',
  )
  assert.deepEqual(
    mutationTargets('edit', JSON.stringify({ file_path: 'src/a.c', old_string: 'a', new_string: 'b' })),
    [{ path: 'src/a.c', kind: 'modified' }],
  )
  assert.deepEqual(
    mutationTargets('edit', JSON.stringify({ file_path: 'src/a.c', old_string: 'a', new_string: 'a' })),
    [],
    'a replacement that changes nothing is not a changed file',
  )
  assert.deepEqual(
    mutationTargets('str_replace_editor', JSON.stringify({ command: 'create', path: 'src/b.c', file_text: 'x' })),
    [{ path: 'src/b.c', kind: 'added' }],
  )
  assert.deepEqual(mutationTargets('read', JSON.stringify({ file_path: 'src/a.c' })), [], 'reads write nothing')
  assert.deepEqual(mutationTargets('write', '{oops'), [], 'a malformed call names no file')
})

test('a patch reports every file it adds, updates, deletes or moves', () => {
  const patch = [
    '*** Begin Patch',
    '*** Add File: src/new.c',
    '+int x;',
    '*** Update File: src/old.c',
    '@@',
    '-a',
    '+b',
    '*** Move to: src/moved.c',
    '*** Delete File: src/gone.c',
    '*** End Patch',
  ].join('\n')
  assert.deepEqual(
    mutationTargets('apply_patch', JSON.stringify({ input: patch })),
    [
      { path: 'src/new.c', kind: 'added' },
      { path: 'src/old.c', kind: 'deleted' },
      { path: 'src/moved.c', kind: 'added' },
      { path: 'src/gone.c', kind: 'deleted' },
    ],
    'a move leaves its source behind and creates the target',
  )
})

test('the Turn signature reads tool rows once each and skips failed calls', () => {
  const rows = [
    toolRow('write', { file_path: 'src/a.c', content: 'x' }),
    toolRow('edit', { file_path: 'src/a.c', old_string: 'a', new_string: 'b' }),
    toolRow('read', { file_path: 'src/a.c' }),
    { kind: 'assistant-step', data: {} },
    { kind: 'tool-call', data: { root: { name: 'write', call: { name: 'write', argsRaw: '{"file_path":"src/b.c","content":"x"}' }, isError: true } } },
  ]
  const signature = turnChangeSignature(snapshotOf(rows), 1)
  assert.deepEqual(
    parseTurnChanges(signature),
    [{ path: 'src/a.c' }],
    'a path written and then edited is one row, and a rejected write leaves none',
  )
  assert.equal(turnChangeSignature(snapshotOf(rows), 2), '', 'another Turn owns none of these rows')
})

test('a write result says whether it created or rewrote its file', () => {
  const created = turnChangeSignature(
    snapshotOf([toolRow('write', { file_path: 'src/a.c', content: 'x' }, { operation: 'create', path: 'src/a.c' })]),
    1,
  )
  assert.deepEqual(parseTurnChanges(created), [{ path: 'src/a.c', kind: 'added' }])

  const rewritten = turnChangeSignature(
    snapshotOf([toolRow('write', { file_path: 'src/a.c', content: 'x' }, { operation: 'update' })]),
    1,
  )
  assert.deepEqual(parseTurnChanges(rewritten), [{ path: 'src/a.c', kind: 'modified' }],
    'the card still labels a file after its change was accepted and left the decoration store')
})

test('an absolute path inside the root is shortened for the editor', () => {
  assert.equal(workspaceRelative('/repo/src/a.c', '/repo'), 'src/a.c')
  assert.equal(workspaceRelative('./src/a.c', '/repo'), 'src/a.c')
  assert.equal(workspaceRelative('src\\a.c', '/repo'), 'src/a.c')
  assert.equal(workspaceRelative('/elsewhere/a.c', '/repo'), '/elsewhere/a.c', 'a file outside the root keeps its path')
})

test('the card stays hidden outside the code workbench', async () => {
  const h = await harness({ panel: 'other-panel', rows: [toolRow('write', { file_path: 'src/a.c', content: 'x' })] })
  assert.equal(h.container.querySelector('.dc-turn-changes'), null, 'the plain conversation keeps its transcript alone')
  await h.unmount()
  reset()
})

test('one file becomes its own row with its Kind, delta and review', async () => {
  const h = await harness({
    rows: [toolRow('write', { file_path: 'src/a.c', content: 'x' })],
    changes: { 'src/a.c': 'added' },
    stats: { 'src/a.c': { added: 12, deleted: 0 } },
  })
  const card = h.container.querySelector('.dc-turn-changes')
  assert.ok(card, 'a Turn that wrote a file carries a card')
  assert.equal(card.querySelectorAll('.dc-changes-row').length, 1)
  assert.equal(card.querySelector('.dc-changes-name')?.textContent, 'a.c')
  assert.equal(card.querySelector('.dc-turn-changes-kind')?.textContent, '新增', 'the Host record owns the Kind')
  assert.equal(card.querySelector('.dc-changes-name')?.getAttribute('data-change'), 'added')

  await h.waitStats()
  assert.equal(card.querySelector('.dc-changes-added')?.textContent, '+12')
  assert.equal(card.querySelector('.dc-changes-deleted')?.textContent, '-0')
  assert.equal(card.querySelector('.dc-turn-changes-review')?.textContent, '查看变更')

  await h.click(card.querySelector('.dc-changes-row'))
  assert.deepEqual(h.opened, ['src/a.c'], 'the row opens the file in the workbench review')
  await h.unmount()
  reset()
})

test('several files fold under a count header, and a deleted row has no gesture', async () => {
  const h = await harness({
    rows: [
      toolRow('apply_patch', { input: '*** Begin Patch\n*** Add File: src/a.c\n*** Delete File: src/b.c\n*** End Patch' }),
      toolRow('write', { file_path: 'src/c.c', content: 'x' }),
    ],
    changes: { 'src/a.c': 'added', 'src/b.c': 'deleted', 'src/c.c': 'modified' },
    counts: { 'src/a.c': { before: undefined, after: 4 }, 'src/b.c': { before: 9, after: undefined } },
  })
  const card = h.container.querySelector('.dc-turn-changes')
  assert.equal(card.querySelector('.dc-changes-count')?.textContent, '3 个文件已更改')
  assert.equal(card.querySelectorAll('.dc-changes-row').length, 3)

  const deleted = card.querySelector('.dc-changes-row[data-flat="true"]')
  assert.ok(deleted, 'a deleted file is stated, not offered')
  assert.equal(deleted.querySelector('.dc-changes-name')?.textContent, 'b.c')
  assert.equal(deleted.querySelector('.dc-changes-added')?.textContent, '+0')
  assert.equal(deleted.querySelector('.dc-changes-deleted')?.textContent, '-9')

  await h.click(card.querySelector('.dc-turn-changes-toggle'))
  assert.equal(card.querySelectorAll('.dc-changes-row').length, 0, 'the header folds the rows away')

  await h.click(card.querySelector('.dc-turn-changes-review'))
  assert.deepEqual(h.opened, ['src/a.c'], 'the header reviews the first file')
  await h.unmount()
  reset()
})

test('a Turn that wrote nothing renders no card', async () => {
  const h = await harness({ rows: [toolRow('read', { file_path: 'src/a.c' })] })
  assert.equal(h.container.querySelector('.dc-turn-changes'), null)
  await h.unmount()
  reset()
})
