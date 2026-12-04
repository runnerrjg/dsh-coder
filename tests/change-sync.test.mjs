/**
 * Workspace change sync: the single writer behind the explorer colors and the
 * change list above the composer.
 *
 * The list is fed by what the agent's file tools wrote, never by "this folder
 * has files". A workspace without Git must therefore report nothing until the
 * agent actually writes; an older Host falls back to the Git working tree.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-sync', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/panel/changeSync.ts',
    '--outDir', '.test-build-sync',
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

const { syncWorkspaceChanges } = await import(new URL('../.test-build-sync/panel/changeSync.js', import.meta.url).href)
const { changesOf, clearDismissed, dismissChanges, lineCountsOf } = await import(
  new URL('../.test-build-sync/store.js', import.meta.url).href
)

after(() => rmSync(out, { recursive: true, force: true }))

/** A runtime stub whose faces are the agent record and the Git baseline. */
function runtimeWith({ files, status } = {}) {
  return {
    files: {
      ...files === undefined ? {} : { agentChanges: async () => files },
      ...status === undefined ? {} : { vcs: async () => status },
    },
  }
}

/** Sorted entries of a scope's decoration map. */
function decorations(scope) {
  return [...changesOf(scope).getSnapshot()].sort(([left], [right]) => left.localeCompare(right))
}

test('only the paths the agent wrote are decorated', async () => {
  const scope = '/repo-agent'
  await syncWorkspaceChanges(runtimeWith({
    files: [
      { path: 'src/a.ts', kind: 'modified', before: 12, after: 15 },
      { path: 'src/new.ts', kind: 'added', before: undefined, after: 40 },
    ],
  }), 's1', scope)
  assert.deepEqual(decorations(scope), [['src/a.ts', 'modified'], ['src/new.ts', 'added']])
  assert.deepEqual(lineCountsOf(scope).getSnapshot().get('src/a.ts'), { before: 12, after: 15 })
})

test('an untouched workspace stays empty, with or without Git', async () => {
  const scope = '/repo-quiet'
  await syncWorkspaceChanges(runtimeWith({ files: [] }), 's1', scope)
  assert.deepEqual(decorations(scope), [], 'no agent writes means no rows')
})

test('a deleted file keeps its removal count', async () => {
  const scope = '/repo-delete'
  await syncWorkspaceChanges(runtimeWith({
    files: [{ path: 'src/gone.ts', kind: 'deleted', before: 7, after: undefined }],
  }), 's1', scope)
  assert.deepEqual(decorations(scope), [['src/gone.ts', 'deleted']])
  assert.deepEqual(lineCountsOf(scope).getSnapshot().get('src/gone.ts'), { before: 7 })
})

test('a later write replaces the record, so accepted and reverted rows clear', async () => {
  const scope = '/repo-replace'
  changesOf(scope).set(new Map([['src/old.ts', 'modified']]))
  await syncWorkspaceChanges(runtimeWith({ files: [] }), 's1', scope)
  assert.deepEqual(decorations(scope), [])
  assert.equal(lineCountsOf(scope).getSnapshot().size, 0)
})

test('accepted paths stay out of the list', async () => {
  const scope = '/repo-accepted'
  dismissChanges(scope, ['src/b.ts'])
  await syncWorkspaceChanges(runtimeWith({
    files: [
      { path: 'src/a.ts', kind: 'modified', before: 1, after: 2 },
      { path: 'src/b.ts', kind: 'added', before: undefined, after: 3 },
    ],
  }), 's1', scope)
  assert.deepEqual(decorations(scope), [['src/a.ts', 'modified']], 'the accepted path is filtered')
  clearDismissed(scope)
})

test('an older Host falls back to the Git working tree', async () => {
  const scope = '/repo-old-host'
  await syncWorkspaceChanges(runtimeWith({
    status: { repository: true, changes: { 'src/a.ts': 'modified', 'src/b.ts': 'added' } },
  }), 's1', scope)
  assert.deepEqual(decorations(scope), [['src/a.ts', 'modified'], ['src/b.ts', 'added']])
})

test('an older Host outside Git reports nothing instead of every file', async () => {
  const scope = '/repo-old-no-git'
  changesOf(scope).set(new Map([['src/a.ts', 'modified']]))
  await syncWorkspaceChanges(runtimeWith({ status: { repository: false, changes: {} } }), 's1', scope)
  assert.deepEqual(decorations(scope), [['src/a.ts', 'modified']], 'the folder listing is not an agent edit')
})

test('a failing read leaves the decorations untouched', async () => {
  const scope = '/repo-failure'
  changesOf(scope).set(new Map([['src/a.ts', 'modified']]))
  await syncWorkspaceChanges({
    files: { agentChanges: async () => { throw new Error('offline') } },
  }, 's1', scope)
  assert.deepEqual(decorations(scope), [['src/a.ts', 'modified']])
})
