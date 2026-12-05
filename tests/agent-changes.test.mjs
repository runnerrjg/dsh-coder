/**
 * The Session's agent-change record: which paths the file tools wrote, with the
 * line counts around each write. This is what keeps the change list honest —
 * a file merely present in the folder never enters it.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-agent-changes', import.meta.url))

rmSync(out, { recursive: true, force: true })
// Compile the tracker alone; it imports no other source file.
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/host/agentChanges.ts',
    '--outDir', '.test-build-agent-changes',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const { AgentChangeTracker, countFileLines, readBaselineText } = await import(
  new URL('../.test-build-agent-changes/agentChanges.js', import.meta.url).href
)

let dir
before(async () => { dir = await mkdtemp(join(tmpdir(), 'dsh-coder-agent-changes-')) })
after(async () => {
  await rm(dir, { recursive: true, force: true })
  await rm(out, { recursive: true, force: true })
})

test('a new file is added, and later edits keep it added', () => {
  const tracker = new AgentChangeTracker()
  tracker.record('s1', '/repo/a.ts', 'added', undefined, 3)
  tracker.record('s1', '/repo/a.ts', 'modified', 3, 5)
  assert.deepEqual(tracker.list('s1'), [{ path: '/repo/a.ts', kind: 'added', before: undefined, after: 5 }])
})

test('a modified file keeps the first baseline and the latest size', () => {
  const tracker = new AgentChangeTracker()
  tracker.record('s1', '/repo/b.ts', 'modified', 10, 12)
  tracker.record('s1', '/repo/b.ts', 'modified', 12, 9)
  const [file] = tracker.list('s1')
  assert.equal(file.kind, 'modified')
  assert.equal(file.before, 10, 'the baseline is the state before the first write')
  assert.equal(file.after, 9, 'the size is the latest state')
})

test('a deletion keeps the lines it removed', () => {
  const tracker = new AgentChangeTracker()
  tracker.record('s1', '/repo/c.ts', 'deleted', 7, undefined)
  assert.deepEqual(tracker.list('s1'), [{ path: '/repo/c.ts', kind: 'deleted', before: 7, after: undefined }])
})

test('records are per Session and forgettable', () => {
  const tracker = new AgentChangeTracker()
  tracker.record('s1', '/repo/a.ts', 'added', undefined, 1)
  tracker.record('s2', '/repo/b.ts', 'modified', 1, 2)
  assert.equal(tracker.list('s1').length, 1)
  assert.equal(tracker.list('s2').length, 1)
  assert.equal(tracker.list('s3').length, 0, 'a Session with no writes has no list')
  tracker.forget('s1')
  assert.deepEqual(tracker.list('s1'), [])
  assert.equal(tracker.list('s2').length, 1, 'other Sessions are untouched')
})

test('countFileLines counts real files and skips binary ones', async () => {
  const file = join(dir, 'sample.txt')
  await writeFile(file, 'one\ntwo\nthree\n')
  assert.equal(await countFileLines(file), 3)
  await writeFile(file, '')
  assert.equal(await countFileLines(file), 0)
  const binary = join(dir, 'sample.bin')
  await writeFile(binary, Buffer.from([0x00, 0x01, 0x02]))
  assert.equal(await countFileLines(binary), undefined, 'a binary file has no line count')
  assert.equal(await countFileLines(join(dir, 'missing.txt')), undefined)
})

test('only the first write keeps the text it replaced', () => {
  const tracker = new AgentChangeTracker()
  tracker.record('s1', '/repo/a.ts', 'modified', 2, 3, 'old\n')
  tracker.record('s1', '/repo/a.ts', 'modified', 3, 4, 'newer\n')
  assert.equal(tracker.baseline('s1', '/repo/a.ts'), 'old\n', 'later writes never overwrite the baseline')
  assert.equal(tracker.has('s1', '/repo/a.ts'), true)
  assert.equal(tracker.has('s1', '/repo/b.ts'), false)
  assert.equal(tracker.baseline('s1', '/repo/b.ts'), undefined)
  assert.deepEqual(tracker.list('s1'), [{ path: '/repo/a.ts', kind: 'modified', before: 2, after: 4 }],
    'the list never carries the baseline text')
})

test('readBaselineText reports the pre-write text, empty for a new file', async () => {
  const existing = join(dir, 'baseline.txt')
  await writeFile(existing, 'before\n')
  assert.equal(await readBaselineText(existing), 'before\n')
  assert.equal(await readBaselineText(join(dir, 'never-written.txt')), '', 'a missing file started empty')
  const binary = join(dir, 'baseline.bin')
  await writeFile(binary, Buffer.from([0x00, 0x01]))
  assert.equal(await readBaselineText(binary), undefined, 'binary text cannot back a review')
})
