/**
 * "Add to conversation" insertion checks.
 *
 * A path fragment must reach the composer as an `@path` mention — a reference
 * chip where the client has one, typed draft text where it does not — and never
 * as a quoted `Directory: …` block. Only an editor selection travels as a quote.
 * These checks drive the real insertion helper with fake composer faces.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-add-to-chat', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/chat/addToChat.ts',
    '--outDir', '.test-build-add-to-chat',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const { insertFragment } = await import(new URL('../.test-build-add-to-chat/chat/addToChat.js', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

/**
 * A composer face with the surface a version exposes.
 * @param options - draft state and which insertion paths exist.
 * @returns the fake input plus the calls it recorded.
 */
function composer({ draft = '', phase = 'plain', refs = true, refsAccepted = true, quoteAccepted = true } = {}) {
  const calls = { quotes: [], references: [], drafts: [], notices: [], focus: 0 }
  const input = {
    insertQuote(text, summary) {
      calls.quotes.push({ text, summary })
      return quoteAccepted
    },
    focus() { calls.focus += 1 },
    setDraft(text) { calls.drafts.push(text) },
    state: { getSnapshot: () => ({ draft, phase }), subscribe: () => () => {} },
    notify(level, text) { calls.notices.push({ level, text }) },
  }
  if (refs) {
    input.addReferences = (references) => {
      calls.references.push(references)
      return refsAccepted
    }
    input.canInsertReferences = () => true
  }
  return { input, calls }
}

/** A folder handed over by the explorer. */
const folder = { path: 'helloworld', startLine: 1, endLine: 1, text: '', kind: 'directory', mode: 'reference' }

/** A file selection handed over by the editor. */
const selection = { path: 'src/a.c', startLine: 3, endLine: 4, text: 'int x;\nint y;' }

test('a folder becomes one reference chip where the client has chips', () => {
  const { input, calls } = composer()
  assert.equal(insertFragment(input, folder), true)
  assert.deepEqual(calls.references, [[{
    source: 'reference',
    ref: '@helloworld/',
    label: 'helloworld/',
    appearance: 'folder',
    clipboardText: '@helloworld/',
  }]])
  assert.deepEqual(calls.quotes, [], 'a reference is a mention, not a quote')
  assert.deepEqual(calls.drafts, [])
  assert.equal(calls.focus, 1)
})

test('without chips the mention is typed into an empty draft', () => {
  const { input, calls } = composer({ refs: false })
  assert.equal(insertFragment(input, folder), true)
  assert.deepEqual(calls.drafts, ['@helloworld/ '], 'the message still names the path instead of quoting it')
  assert.deepEqual(calls.quotes, [], 'no Directory block reaches the transcript')
  assert.deepEqual(calls.notices, [])
  assert.equal(calls.focus, 1)
})

test('a rejected chip falls back to the typed mention', () => {
  const { input, calls } = composer({ refsAccepted: false })
  assert.equal(insertFragment(input, folder), true)
  assert.deepEqual(calls.drafts, ['@helloworld/ '])
  assert.deepEqual(calls.quotes, [])
})

test('a draft with text is never replaced, and the gesture says why', () => {
  const { input, calls } = composer({ refs: false, draft: '先把这个改掉' })
  assert.equal(insertFragment(input, folder), false)
  assert.deepEqual(calls.drafts, [], 'a half-written message survives')
  assert.deepEqual(calls.quotes, [], 'and no quote is buried in it either')
  assert.equal(calls.notices.length, 1)
  assert.equal(calls.notices[0].level, 'error')
  assert.match(calls.notices[0].text, /@/)
})

test('a busy composer is left alone', () => {
  const { input, calls } = composer({ refs: false, phase: 'sending' })
  assert.equal(insertFragment(input, folder), false)
  assert.deepEqual(calls.drafts, [])
  assert.equal(calls.notices.length, 1)
})

test('a path that cannot be spelled as a mention is never quoted instead', () => {
  const { input, calls } = composer()
  assert.equal(insertFragment(input, { ...folder, path: 'odd"name' }), false)
  assert.deepEqual(calls.quotes, [])
  assert.deepEqual(calls.drafts, [])
  assert.equal(calls.notices.length, 1)
})

test('an editor selection still travels as a quote with its code', () => {
  const { input, calls } = composer()
  assert.equal(insertFragment(input, selection), true)
  assert.equal(calls.quotes.length, 1)
  assert.equal(calls.quotes[0].text, 'File: src/a.c\nLines: 3-4\n```c\nint x;\nint y;\n```')
  assert.deepEqual(calls.quotes[0].summary, { label: 'a.c', title: 'src/a.c', detail: '3-4', body: '' })
  assert.deepEqual(calls.references, [], 'a selection is not a mention: its code has to travel')
})
