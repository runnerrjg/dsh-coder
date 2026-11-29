/**
 * File client checks: `read` returns the file's exact text and the version the
 * plugin's write route checks, which is the data path behind "open a file".
 * The client reaches that route over `fetch`; these tests stub it.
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

/** Answer the Host route with one envelope. */
function stubHost(value, status = 200) {
  globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => value })
}

// A read whose last line ends with a newline: the editor must see (and later
// write back) that byte, which the Remote's line pages do not carry.
stubHost({
  ok: true,
  value: { path: 'notes.txt', absolutePath: '/repo/notes.txt', text: 'a\nb\n', version: 'host-v1' },
})

/** A remote that only has to satisfy the members the client touches. */
function remote() {
  return {
    workspaceFiles: {
      async read() { throw new Error('reads go through the Host route') },
      async list() { throw new Error('not used') },
      async *changes() {},
    },
    terminal: {},
    $stream() { throw new Error('not used') },
  }
}

test('read keeps the exact text and the version the write route checks', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/dsh-coder/api')
    assert.deepEqual(JSON.parse(init.body), { op: 'read', sessionId: 's1', path: 'notes.txt' })
    return {
      ok: true,
      json: async () => ({
        ok: true,
        value: { absolutePath: '/repo/notes.txt', text: 'a\nb\n', version: 'host-v1' },
      }),
    }
  }
  const file = await createFileClient(remote()).read('s1', 'notes.txt')
  assert.equal(file.text, 'a\nb\n', 'the trailing newline survives the read')
  assert.equal(file.path, '/repo/notes.txt')
  assert.equal(file.version, 'host-v1', 'the version is the one the write route checks')
})

test('a refused read surfaces as a CoderError', async () => {
  stubHost({ ok: false, code: 'not-found', message: 'notes.txt does not exist' }, 404)
  await assert.rejects(() => createFileClient(remote()).read('s1', 'notes.txt'), /does not exist/)
})

test('media turns the hosted base64 bytes into a data URL', async () => {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, '/dsh-coder/api')
    assert.deepEqual(JSON.parse(init.body), { op: 'media', sessionId: 's1', path: 'icon.svg' })
    return {
      ok: true,
      json: async () => ({
        ok: true,
        value: { mime: 'image/svg+xml', base64: 'PHN2Zy8+', bytes: 7 },
      }),
    }
  }
  const image = await createFileClient(remote()).media('s1', 'icon.svg')
  assert.equal(image.mime, 'image/svg+xml')
  assert.equal(image.dataUrl, 'data:image/svg+xml;base64,PHN2Zy8+', 'the img src is a data URL')
  assert.equal(image.bytes, 7)
})

test('a refused media read surfaces as a CoderError', async () => {
  stubHost({ ok: false, code: 'not-media', message: 'notes.txt is not an image the preview can render' }, 422)
  await assert.rejects(() => createFileClient(remote()).media('s1', 'notes.txt'), /not an image/)
})

test('list reports the host entries untouched', async () => {
  const files = remote()
  files.workspaceFiles.list = async (_session, path) => ({
    ok: true,
    value: { path, entries: [{ name: 'src', type: 'directory' }], truncated: false },
  })
  const listing = await createFileClient(files).list('s1', '.')
  assert.deepEqual(listing.entries, [{ name: 'src', type: 'directory' }])
})

rmSync(out, { recursive: true, force: true })
