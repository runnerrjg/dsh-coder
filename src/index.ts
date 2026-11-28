/**
 * dsh-coder host half.
 *
 * The browser bundle is served by the Web plugin table from this package's
 * `dsh.client` declaration; this module only adds the one capability the
 * shipping Remotes do not expose: session-scoped file writes.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  CoderFileError,
  copyPath,
  DEFAULT_FILES_CONFIG,
  listDirectory,
  makeDirectory,
  readFile,
  renamePath,
  removePath,
  statFile,
  writeFile,
  type CoderFilesConfig,
} from './host/files.ts'

/** Cordis plugin name, matching the inserted Loader row. */
export const name = 'dsh-coder'

/** The Web server is the transport; everything else is looked up lazily. */
export const inject = ['webServer']

/** Route prefix owned by this plugin. */
export const ROUTE = '/dsh-coder/api'

/** The slice of the Host workspaceFiles service the code workbench needs. */
interface WorkspaceFilesService {
  scopeOf(sessionId: string, signal?: AbortSignal): Promise<{ workspaceRoot: string } | undefined>
}

/** The Cordis context slice this plugin uses. */
interface HostContext {
  get(key: string): unknown
  effect(install: () => (() => void) | undefined, label?: string): () => void
}

/** The slice of the Web server service this plugin registers on. */
interface WebServerService {
  register(route: {
    kind: 'exact' | 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
    auth?: 'required' | 'anonymous' | 'deny'
  }): () => void
}

/** Request envelope shared by every operation. */
interface CoderRequest {
  op?: unknown
  sessionId?: unknown
  path?: unknown
  src?: unknown
  dst?: unknown
  text?: unknown
  expectedVersion?: unknown
}

/** Largest request body accepted, in bytes. */
const MAX_BODY_BYTES = 32 * 1024 * 1024

/** Read and parse a JSON request body. */
async function readJsonBody(req: IncomingMessage): Promise<CoderRequest> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new CoderFileError('too-large', 'Request body is too large')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as CoderRequest
  } catch {
    throw new CoderFileError('bad-request', 'Request body is not JSON')
  }
}

/** Write one JSON response; the quota is small enough not to need streaming. */
function respond(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(text)
}

/** Reject anything that is not a string field. */
function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new CoderFileError('bad-request', `${field} must be a non-empty string`)
  }
  return value
}

/**
 * Register the code workbench's file API.
 * @param ctx - Host context carrying the Web server and the workspace resolver.
 * @param config - size and containment limits from the Loader row config.
 * @returns the disposer removing the route.
 */
export function apply(ctx: HostContext, config: Partial<CoderFilesConfig> = {}): () => void {
  const limits: CoderFilesConfig = { ...DEFAULT_FILES_CONFIG, ...config }
  const webServer = ctx.get('webServer') as WebServerService | undefined
  if (webServer === undefined) throw new Error('dsh-coder: the webServer service is required')

  const rootOf = async (sessionId: string): Promise<string> => {
    const files = ctx.get('workspaceFiles') as WorkspaceFilesService | undefined
    if (files === undefined) throw new CoderFileError('bad-request', 'The workspaceFiles service is not mounted')
    const scope = await files.scopeOf(sessionId)
    if (scope === undefined) throw new CoderFileError('not-found', `Session ${sessionId} has no workspace`)
    return scope.workspaceRoot
  }

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST')
      respond(res, 405, { ok: false, code: 'bad-request', message: 'Only POST is supported' })
      return
    }
    try {
      const body = await readJsonBody(req)
      const op = requiredString(body.op, 'op')
      const sessionId = requiredString(body.sessionId, 'sessionId')
      const root = await rootOf(sessionId)
      switch (op) {
        case 'root': {
          respond(res, 200, { ok: true, value: { sessionId, root } })
          return
        }
        case 'read': {
          const result = await readFile(root, requiredString(body.path, 'path'), limits)
          respond(res, 200, { ok: true, value: result })
          return
        }
        case 'stat': {
          const result = await statFile(root, requiredString(body.path, 'path'), limits)
          respond(res, 200, { ok: true, value: result })
          return
        }
        case 'write': {
          const text = typeof body.text === 'string' ? body.text : undefined
          if (text === undefined) throw new CoderFileError('bad-request', 'text must be a string')
          const expectedVersion = typeof body.expectedVersion === 'string' ? body.expectedVersion : undefined
          const result = await writeFile(root, requiredString(body.path, 'path'), text, expectedVersion, limits)
          respond(res, 200, { ok: true, value: result })
          return
        }
        case 'list': {
          const result = await listDirectory(root, typeof body.path === 'string' ? body.path : '.', limits)
          respond(res, 200, { ok: true, value: result })
          return
        }
        case 'mkdir': {
          await makeDirectory(root, requiredString(body.path, 'path'), limits)
          respond(res, 200, { ok: true, value: {} })
          return
        }
        case 'remove': {
          await removePath(root, requiredString(body.path, 'path'), limits)
          respond(res, 200, { ok: true, value: {} })
          return
        }
        case 'rename': {
          const src = requiredString(body.src, 'src')
          const dst = requiredString(body.dst, 'dst')
          await renamePath(root, src, dst, limits)
          respond(res, 200, { ok: true, value: {} })
          return
        }
        case 'copy': {
          const src = requiredString(body.src, 'src')
          const dst = requiredString(body.dst, 'dst')
          await copyPath(root, src, dst, limits)
          respond(res, 200, { ok: true, value: {} })
          return
        }
        default: {
          throw new CoderFileError('bad-request', `Unknown operation ${op}`)
        }
      }
    } catch (error) {
      if (error instanceof CoderFileError) {
        const status = error.code === 'bad-request' ? 400
          : error.code === 'not-found' ? 404
            : error.code === 'outside-workspace' ? 403
              : error.code === 'version-conflict' ? 409 : 422
        respond(res, status, { ok: false, code: error.code, message: error.message })
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      respond(res, 500, { ok: false, code: 'bad-request', message })
    }
  }

  const dispose = webServer.register({ kind: 'prefix', path: ROUTE, auth: 'required', handler })
  ctx.effect(() => dispose, 'dsh-coder: file api route')
  return dispose
}
