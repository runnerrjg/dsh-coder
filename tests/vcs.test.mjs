/**
 * Working-tree baseline used by the explorer's SCM decorations.
 *
 * A workspace outside Git has no baseline; a repository reports which paths an
 * agent added, edited or deleted, so the tree can color them like VS Code.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { gitStatus } from '../src/host/vcs.ts'

let plain
let repo
const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'pipe' })
    return true
  } catch {
    return false
  }
})()

/** Run one Git command inside the fixture repository. */
function git(args) {
  return execFileSync(
    'git',
    ['-C', repo, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', ...args],
    { stdio: 'pipe' },
  )
}

before(async () => {
  plain = await mkdtemp(join(tmpdir(), 'dsh-coder-novcs-'))
  repo = await mkdtemp(join(tmpdir(), 'dsh-coder-vcs-'))
  if (!hasGit) return
  git(['init'])
  await writeFile(join(repo, 'tracked.txt'), 'one\n')
  await writeFile(join(repo, 'gone.txt'), 'bye\n')
  git(['add', '.'])
  git(['commit', '-m', 'initial'])
  // One edit, one new file and one deletion: the three decorations.
  await writeFile(join(repo, 'tracked.txt'), 'two\n')
  await writeFile(join(repo, 'fresh.txt'), 'new\n')
  await unlink(join(repo, 'gone.txt'))
})

after(async () => {
  await rm(plain, { recursive: true, force: true })
  await rm(repo, { recursive: true, force: true })
})

test('a workspace outside Git reports no baseline', async () => {
  const status = await gitStatus(plain)
  assert.equal(status.repository, false, 'a plain folder is not a work tree')
  assert.deepEqual(status.changes, {}, 'nothing to compare against')
})

test('a work tree maps its status to the three decorations', { skip: !hasGit }, async () => {
  const status = await gitStatus(repo)
  assert.equal(status.repository, true)
  assert.equal(status.changes['tracked.txt'], 'modified', 'an edited tracked file is modified')
  assert.equal(status.changes['fresh.txt'], 'added', 'an untracked file is added')
  assert.equal(status.changes['gone.txt'], 'deleted', 'a removed tracked file is deleted')
})
