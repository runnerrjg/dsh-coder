/**
 * Integration test for the built host half: it must register one
 * session-scoped file route and answer the workbench's read/write calls.
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { after, before, test } from 'node:test'

let root
let handler
let route

const plugin = await import('../lib/index.js')

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-coder-host-'))
  await writeFile(join(root, 'hello.txt'), 'hi\n')
  const ctx = {
    get(key) {
      if (key === 'webServer') {
        return {
          register(options) {
            route = options
            handler = options.handler
            return () => {}
          },
        }
      }
      if (key === 'workspaceFiles') {
        return { scopeOf: async (sessionId) => sessionId === 'known' ? { workspaceRoot: root } : undefined }
      }
      return undefined
    },
    effect: (install) => install() ?? (() => {}),
  }
  plugin.apply(ctx)
})

after(async () => {
  await rm(root, { recursive: true, force: true })
})

/** Call the route with one JSON body and return the parsed answer. */
async function call(body, method = 'POST') {
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  req.method = method
  const answer = { status: 200, headers: {}, body: '' }
  const res = {
    set statusCode(value) { answer.status = value },
    get statusCode() { return answer.status },
    setHeader(name, value) { answer.headers[name] = value },
    end(text) { answer.body = text },
  }
  await handler(req, res)
  return { ...answer, json: answer.body === '' ? undefined : JSON.parse(answer.body) }
}

test('registers exactly one authenticated prefix route', () => {
  assert.equal(route.path, '/dsh-coder/api')
  assert.equal(route.kind, 'prefix')
  assert.equal(route.auth, 'required')
})

test('reports the resolved session workspace root', async () => {
  const answer = await call({ op: 'root', sessionId: 'known' })
  assert.equal(answer.status, 200)
  assert.equal(answer.json.value.root, root)
  assert.equal(answer.json.value.sessionId, 'known')
})

test('reads a file inside the session workspace', async () => {
  const answer = await call({ op: 'read', sessionId: 'known', path: 'hello.txt' })
  assert.equal(answer.status, 200)
  assert.equal(answer.json.ok, true)
  assert.equal(answer.json.value.text, 'hi\n')
  assert.match(answer.json.value.version, /^[0-9a-f]{32}$/)
})

test('writes then reads the new content', async () => {
  const read = await call({ op: 'read', sessionId: 'known', path: 'hello.txt' })
  const write = await call({
    op: 'write',
    sessionId: 'known',
    path: 'hello.txt',
    text: 'updated\n',
    expectedVersion: read.json.value.version,
  })
  assert.equal(write.status, 200)
  const again = await call({ op: 'read', sessionId: 'known', path: 'hello.txt' })
  assert.equal(again.json.value.text, 'updated\n')
})

test('rejects a stale expectedVersion with 409', async () => {
  const answer = await call({
    op: 'write',
    sessionId: 'known',
    path: 'hello.txt',
    text: 'stale\n',
    expectedVersion: 'deadbeefdeadbeefdeadbeefdeadbeef',
  })
  assert.equal(answer.status, 409)
  assert.equal(answer.json.code, 'version-conflict')
})

test('rejects an unknown session and unknown operation', async () => {
  const session = await call({ op: 'read', sessionId: 'missing', path: 'hello.txt' })
  assert.equal(session.status, 404)
  const op = await call({ op: 'chmod', sessionId: 'known', path: 'hello.txt' })
  assert.equal(op.status, 400)
})

test('refuses non-POST methods', async () => {
  const answer = await call({}, 'GET')
  assert.equal(answer.status, 405)
})

test('renames and copies a file through the host route', async () => {
  const copyRes = await call({ op: 'copy', sessionId: 'known', src: 'hello.txt', dst: 'hello-copy.txt' })
  assert.equal(copyRes.status, 200)
  const readCopy = await call({ op: 'read', sessionId: 'known', path: 'hello-copy.txt' })
  assert.equal(readCopy.status, 200)
  assert.equal(readCopy.json.value.text, 'updated\n')

  const renameRes = await call({ op: 'rename', sessionId: 'known', src: 'hello-copy.txt', dst: 'hello-renamed.txt' })
  assert.equal(renameRes.status, 200)
  const readOld = await call({ op: 'read', sessionId: 'known', path: 'hello-copy.txt' })
  assert.equal(readOld.status, 404)
  const readNew = await call({ op: 'read', sessionId: 'known', path: 'hello-renamed.txt' })
  assert.equal(readNew.status, 200)
  assert.equal(readNew.json.value.text, 'updated\n')
})
