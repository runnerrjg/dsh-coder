/**
 * Composer fragment formatting checks.
 *
 * A selection leaves the editor as a `ChatFragment`; the composer shows the
 * summary's label as its chip and sends the quote body to the model. Both are
 * formatted here, so this pins the shape the user sees (`File.tsx:36-45`) and
 * the shape the agent reads.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-fragment', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/editor/fragment.ts',
    '--outDir', '.test-build-fragment',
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

const { fragmentLabel, fragmentMention, fragmentQuote, fragmentRange } = await import(
  new URL('../.test-build-fragment/editor/fragment.js', import.meta.url).href
)

after(() => rmSync(out, { recursive: true, force: true }))

const range = {
  path: 'src/client/editor/DiffOverlay.tsx',
  startLine: 36,
  endLine: 45,
  text: 'const message = error instanceof CoderError ? error.message : String(error)',
}

test('the chip label is the file name alone, so it stays one short line', () => {
  assert.equal(fragmentRange(range), '36-45')
  assert.equal(fragmentLabel(range), 'DiffOverlay.tsx', 'the range lives in the popover, not the chip')
  assert.equal(fragmentRange({ ...range, startLine: 7, endLine: 7 }), '7', 'one line collapses to a single number')
  assert.equal(fragmentLabel({ ...range, path: 'docs/AGENTS.md', startLine: 3, endLine: 3 }), 'AGENTS.md')
})

test('a reference chip mentions the path, using quotes only when needed', () => {
  assert.equal(fragmentMention(range), '@src/client/editor/DiffOverlay.tsx')
  assert.equal(
    fragmentMention({ path: 'src/client/explorer', startLine: 1, endLine: 1, text: '', kind: 'directory' }),
    '@src/client/explorer/',
    'a folder mention keeps its trailing slash',
  )
  assert.equal(
    fragmentMention({ path: 'docs/my notes.md', startLine: 1, endLine: 1, text: '' }),
    '@"docs/my notes.md"',
    'whitespace switches to the quoted grammar',
  )
  assert.equal(
    fragmentMention({ path: 'docs/my notes', startLine: 1, endLine: 1, text: '', kind: 'directory' }),
    '@"docs/my notes/"',
  )
  assert.equal(
    fragmentMention({ path: 'docs/a"b.md', startLine: 1, endLine: 1, text: '' }),
    undefined,
    'a path the grammar cannot spell falls back to the quote path',
  )
})

test('the quote body carries the path, range and a fenced code block', () => {
  assert.equal(
    fragmentQuote(range),
    'File: src/client/editor/DiffOverlay.tsx\n'
      + 'Lines: 36-45\n'
      + '```typescript\n'
      + 'const message = error instanceof CoderError ? error.message : String(error)\n'
      + '```',
  )
})

test('a folder quote lists its entries and carries no line range', () => {
  const folder = {
    path: 'src/client/explorer',
    startLine: 1,
    endLine: 1,
    text: 'Explorer.tsx\nOpenEditors.tsx',
    kind: 'directory',
  }
  assert.equal(fragmentLabel(folder), 'explorer/', 'the chip names the folder, not a line range')
  assert.equal(
    fragmentQuote(folder),
    'Directory: src/client/explorer\n'
      + '```\n'
      + 'Explorer.tsx\n'
      + 'OpenEditors.tsx\n'
      + '```',
  )
})
