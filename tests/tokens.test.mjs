/**
 * Host-token conversion checks.
 *
 * Monaco parses theme colors through `Color.fromHex`, whose `parseHex` requires
 * a leading `#` and otherwise substitutes `Color.red` (see VS Code's
 * `src/vs/base/common/color.ts`). Every value this module produces therefore has
 * to carry its `#`, or the editor paints that surface bright red.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-tokens', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/ui/tokens.ts',
    '--outDir', '.test-build-tokens',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const { toMonacoColor } = await import(new URL('../.test-build-tokens/tokens.js', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

test('toMonacoColor always emits a #-prefixed color', () => {
  assert.equal(toMonacoColor('rgb(77, 107, 254)', '000000'), '#4D6BFE', 'rgb() becomes #RRGGBB')
  assert.equal(toMonacoColor('rgba(77, 107, 254, 0.27)', '000000'), '#4D6BFE45', 'alpha becomes two hex digits')
  assert.equal(toMonacoColor('#abc', '000000'), '#AABBCC', 'short hex expands')
  assert.equal(toMonacoColor('#4d6bfe44', '000000'), '#4D6BFE44', 'eight-digit hex is kept as-is')
})

test('unparsable values fall back to a #-prefixed color', () => {
  assert.equal(toMonacoColor('', 'ffffff08'), '#FFFFFF08', 'empty probe result uses the fallback')
  assert.equal(toMonacoColor('var(--missing)', '4d6bfe'), '#4D6BFE', 'unresolved token uses the fallback')
})
