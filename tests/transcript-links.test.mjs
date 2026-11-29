/**
 * Transcript file-link bridge checks.
 *
 * The conversation opens a file by calling the right Sidebar's `openResource`
 * with a `dsh-resource://file/session/<id>/<path>` address. The workbench has no
 * such surface, so it re-aims that one call at its own editor — which is also
 * the only way a labeled image link keeps its real path, since the renderer
 * drops the `title` attribute for image destinations.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-links', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/panel/transcriptLinks.ts',
    '--outDir', '.test-build-links',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const { installTranscriptFileBridge, sessionFileTarget } = await import(
  new URL('../.test-build-links/panel/transcriptLinks.js', import.meta.url).href
)
const { provideTranscriptOpener } = await import(new URL('../.test-build-links/store.js', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

/** A stand-in for the right Sidebar's navigation controller. */
function navigator() {
  const opened = []
  return {
    opened,
    openResource(address, options) {
      opened.push([address, options])
    },
  }
}

test('a session file address yields the session and its path', () => {
  assert.deepEqual(
    sessionFileTarget('dsh-resource://file/session/s1/dsh-chat/icon.svg'),
    { sessionId: 's1', path: 'dsh-chat/icon.svg' },
  )
  // Absolute paths arrive with an empty first segment; escapes are decoded, and
  // navigation parameters are not part of the path.
  assert.deepEqual(
    sessionFileTarget('dsh-resource://file/session/s1//repo/my%20notes/a.svg?line=12'),
    { sessionId: 's1', path: '/repo/my notes/a.svg' },
  )
  assert.equal(sessionFileTarget('dsh-resource://file/absolute/repo/a.svg'), undefined, 'the session-less scope is left alone')
  assert.equal(sessionFileTarget('dsh-resource://terminal/session/s1/1'), undefined, 'other resource types are left alone')
  assert.equal(sessionFileTarget('dsh-resource://file/session/s1'), undefined, 'a session with no path is not a file')
  assert.equal(sessionFileTarget('dsh-resource://file/session/s1/%E0%A4%A'), undefined, 'a malformed escape is not a file')
})

test('a mounted workbench takes the link, with the path the transcript resolved', () => {
  const service = navigator()
  installTranscriptFileBridge(() => service)
  const stop = provideTranscriptOpener('s1', path => service.opened.push(['editor', path]))

  service.openResource('dsh-resource://file/session/s1/dsh-chat/icon.svg', { params: { line: 3 } })
  assert.deepEqual(service.opened, [['editor', 'dsh-chat/icon.svg']], 'the editor opens the exact path, not the link label')

  stop()
})

test('without a workbench the shipped navigation is untouched', () => {
  const service = navigator()
  installTranscriptFileBridge(() => service)
  service.openResource('dsh-resource://file/session/s-away/notes.md', { params: { line: 2 } })
  assert.deepEqual(service.opened, [['dsh-resource://file/session/s-away/notes.md', { params: { line: 2 } }]])

  // A resource that is not a session file never reaches the editor.
  const stop = provideTranscriptOpener('s1', path => service.opened.push(['editor', path]))
  service.openResource('dsh-resource://browser/session/s1/tab')
  assert.deepEqual(service.opened.at(-1), ['dsh-resource://browser/session/s1/tab', undefined])
  stop()
})

test('installing twice keeps one wrapper, and a missing service is a no-op', () => {
  const service = navigator()
  installTranscriptFileBridge(() => service)
  installTranscriptFileBridge(() => service)
  const stop = provideTranscriptOpener('s2', path => service.opened.push(['editor', path]))
  service.openResource('dsh-resource://file/session/s2/a.txt')
  assert.deepEqual(service.opened, [['editor', 'a.txt']], 'the second install does not stack a wrapper')
  stop()

  assert.doesNotThrow(() => installTranscriptFileBridge(() => undefined))
})
