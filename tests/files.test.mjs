/**
 * Containment and concurrency tests for the plugin's only privileged
 * capability: session-scoped file writes.
 */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, symlink, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import {
  CoderFileError,
  copyPath,
  listDirectory,
  mediaTypeOf,
  readFile as readWorkspaceFile,
  readMedia,
  renamePath,
  removePath,
  writeFile as writeWorkspaceFile,
} from '../src/host/files.ts'

let root

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-coder-'))
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'src', 'main.ts'), 'export const answer = 42\n')
  await mkdir(join(root, '.git'), { recursive: true })
  await writeFile(join(root, '.git', 'config'), '[core]\n')
})

after(async () => {
  await rm(root, { recursive: true, force: true })
})

test('reads a file inside the workspace', async () => {
  const result = await readWorkspaceFile(root, 'src/main.ts')
  assert.equal(result.text, 'export const answer = 42\n')
  assert.equal(result.path, 'src/main.ts')
  assert.match(result.version, /^[0-9a-f]{32}$/)
})

test('rejects traversal outside the workspace', async () => {
  await assert.rejects(
    () => readWorkspaceFile(root, '../escape.txt'),
    (error) => error instanceof CoderFileError && error.code === 'outside-workspace',
  )
  await assert.rejects(
    () => readWorkspaceFile(root, '/etc/hosts'),
    (error) => error instanceof CoderFileError && error.code === 'outside-workspace',
  )
})

test('rejects a symlink that escapes the workspace', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'dsh-coder-outside-'))
  await writeFile(join(outside, 'secret.txt'), 'top secret\n')
  await symlink(outside, join(root, 'link'))
  try {
    await assert.rejects(
      () => readWorkspaceFile(root, 'link/secret.txt'),
      (error) => error instanceof CoderFileError && error.code === 'outside-workspace',
    )
  } finally {
    await rm(join(root, 'link'), { force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('refuses git metadata', async () => {
  await assert.rejects(
    () => readWorkspaceFile(root, '.git/config'),
    (error) => error instanceof CoderFileError && error.code === 'bad-request',
  )
})

test('creates, versions and conflicts on write', async () => {
  const created = await writeWorkspaceFile(root, 'notes/todo.md', '# todo\n', undefined)
  assert.equal(await readFile(join(root, 'notes/todo.md'), 'utf8'), '# todo\n')

  const updated = await writeWorkspaceFile(root, 'notes/todo.md', '# done\n', created.version)
  assert.notEqual(updated.version, created.version)

  await assert.rejects(
    () => writeWorkspaceFile(root, 'notes/todo.md', '# stale\n', created.version),
    (error) => error instanceof CoderFileError && error.code === 'version-conflict',
  )
  await assert.rejects(
    () => writeWorkspaceFile(root, 'notes/todo.md', '# overwrite\n', undefined),
    (error) => error instanceof CoderFileError && error.code === 'version-conflict',
  )
})

test('lists directories with .git hidden and directories first', async () => {
  const listing = await listDirectory(root, '.')
  const names = listing.entries.map(entry => entry.name)
  assert.ok(!names.includes('.git'))
  assert.equal(listing.entries[0].kind, 'directory')
  assert.equal(listing.entries[0].name, 'notes')
})

test('removes an empty directory', async () => {
  await mkdir(join(root, 'empty'))
  await removePath(root, 'empty')
  await assert.rejects(() => readWorkspaceFile(root, 'empty'))
})

test('rejects binary content', async () => {
  await writeFile(join(root, 'blob.bin'), Buffer.from([0, 1, 2, 3]))
  await assert.rejects(
    () => readWorkspaceFile(root, 'blob.bin'),
    (error) => error instanceof CoderFileError && error.code === 'not-text',
  )
})

test('reads an image as base64 with the MIME its extension implies', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="2" height="2"/></svg>\n'
  await writeFile(join(root, 'src', 'icon.svg'), svg)
  const result = await readMedia(root, 'src/icon.svg')
  assert.equal(result.mime, 'image/svg+xml')
  assert.equal(Buffer.from(result.base64, 'base64').toString('utf8'), svg)
  assert.equal(result.path, 'src/icon.svg')
  assert.equal(result.bytes, Buffer.byteLength(svg))
})

test('media reads are limited to renderable images and to the workspace', async () => {
  await writeWorkspaceFile(root, 'notes/plain.txt', 'text\n', undefined)
  assert.equal(mediaTypeOf('a/b/photo.JPEG'), 'image/jpeg')
  assert.equal(mediaTypeOf('no-extension'), undefined)
  await assert.rejects(
    () => readMedia(root, 'notes/plain.txt'),
    (error) => error instanceof CoderFileError && error.code === 'not-media',
  )
  await assert.rejects(
    () => readMedia(root, '../escape.svg'),
    (error) => error instanceof CoderFileError && error.code === 'outside-workspace',
  )
})

test('renames and copies files and directories inside the workspace', async () => {
  await writeWorkspaceFile(root, 'box/a.txt', 'alpha\n', undefined)
  await copyPath(root, 'box/a.txt', 'box/b.txt')
  assert.equal(await readFile(join(root, 'box/b.txt'), 'utf8'), 'alpha\n')

  await renamePath(root, 'box/b.txt', 'box/c.txt')
  assert.equal(await readFile(join(root, 'box/c.txt'), 'utf8'), 'alpha\n')
  await assert.rejects(() => readWorkspaceFile(root, 'box/b.txt'))

  await copyPath(root, 'box', 'box-copy')
  assert.equal(await readFile(join(root, 'box-copy/a.txt'), 'utf8'), 'alpha\n')
  assert.equal(await readFile(join(root, 'box-copy/c.txt'), 'utf8'), 'alpha\n')

  await assert.rejects(
    () => renamePath(root, 'box/a.txt', '../escape.txt'),
    (error) => error instanceof CoderFileError && error.code === 'outside-workspace',
  )
  await assert.rejects(
    () => copyPath(root, 'box/a.txt', '../escape.txt'),
    (error) => error instanceof CoderFileError && error.code === 'outside-workspace',
  )
})
