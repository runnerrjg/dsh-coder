/**
 * File client checks: `read` pages a large file and must reassemble it without
 * duplicating or dropping a line, which is the data path behind "open a file".
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-client', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/services.ts',
    '--outDir', '.test-build-client',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const { createFileClient } = await import(new URL('../.test-build-client/services.js', import.meta.url).href)

/** A remote whose text file is served in fixed pages. */
function pagedRemote(pages) {
  return {
    workspaceFiles: {
      async read(_session, path, range = {}) {
        const offset = range.offset ?? 1
        const page = pages.find(candidate => candidate.offset === offset)
        if (page === undefined) throw new Error(`unexpected offset ${offset}`)
        return { ok: true, value: { absolutePath: `/repo/${path}`, version: 'v1', ...page } }
      },
      async list() { throw new Error('not used') },
      async *changes() {},
    },
    terminal: {},
    $stream() { throw new Error('not used') },
  }
}

test('read reassembles every page of a large file', async () => {
  const client = createFileClient(pagedRemote([
    { offset: 1, lines: 2, text: 'a\nb', eof: false },
    { offset: 3, lines: 2, text: 'c\nd', eof: false },
    { offset: 5, lines: 1, text: 'e', eof: true },
  ]))
  const file = await client.read('s1', 'notes.txt')
  assert.equal(file.text, 'a\nb\nc\nd\ne')
  assert.equal(file.version, 'v1')
})

test('read keeps empty pages from looping forever', async () => {
  const client = createFileClient(pagedRemote([
    { offset: 1, lines: 1, text: 'only', eof: false },
    { offset: 2, lines: 0, text: '', eof: false },
  ]))
  const file = await client.read('s1', 'notes.txt')
  assert.equal(file.text, 'only\n')
})

test('list reports the host entries untouched', async () => {
  const remote = pagedRemote([])
  remote.workspaceFiles.list = async (_session, path) => ({
    ok: true,
    value: { path, entries: [{ name: 'src', type: 'directory' }], truncated: false },
  })
  const client = createFileClient(remote)
  const listing = await client.list('s1', '.')
  assert.deepEqual(listing.entries, [{ name: 'src', type: 'directory' }])
})

test('a failed page surfaces as a CoderError', async () => {
  const remote = pagedRemote([{ offset: 1, lines: 1, text: 'a', eof: false }])
  const client = createFileClient(remote)
  await assert.rejects(() => client.read('s1', 'notes.txt'), /unexpected offset/)
})

rmSync(out, { recursive: true, force: true })
