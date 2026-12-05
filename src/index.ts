/**
 * dsh-coder host half.
 *
 * The browser bundle is served by the Web plugin table from this package's
 * `dsh.client` declaration; this module only adds the one capability the
 * shipping Remotes do not expose: session-scoped file writes.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { userInfo } from 'node:os'
import { isAbsolute, normalize, relative, sep } from 'node:path'
import {
  CoderFileError,
  copyPath,
  DEFAULT_FILES_CONFIG,
  listDirectory,
  makeDirectory,
  readFile,
  readMedia,
  renamePath,
  removePath,
  statFile,
  writeFile,
  internals,
  type CoderFilesConfig,
} from './host/files.ts'
import { gitStatus } from './host/vcs.ts'
import { diffStats, revertPaths } from './host/changes.ts'
import { AgentChangeTracker, countFileLines, readBaselineText } from './host/agentChanges.ts'
import type { AgentChangeKind } from './host/agentChanges.ts'
import { readCoderSettings, writeCoderSettings } from './host/coderConfig.ts'
import { createRule, listRules, readRule, removeRule, writeRule } from './host/rules.ts'
import { listSkills, readSkill, removeSkill, writeSkill } from './host/skills.ts'
import { probeServer } from './host/mcpProbe.ts'
import { installMcp, installSkill, listMarket } from './host/market.ts'
import type { MarketKind } from './host/market.ts'

/** Cordis plugin name, matching the inserted Loader row. */
export const name = 'dsh-coder'

/** The Web server is the transport; everything else is looked up lazily. */
export const inject = ['webServer']

/** Route prefix owned by this plugin. */
export const ROUTE = '/dsh-coder/api'

/** Login name the settings panel prints, with a neutral fallback. */
function userName(): string {
  const declared = process.env.USER ?? process.env.USERNAME
  if (declared !== undefined && declared.trim() !== '') return declared.trim()
  try {
    const resolved = userInfo().username
    return resolved === '' ? '当前用户' : resolved
  } catch {
    return '当前用户'
  }
}

/**
 * The slice of the Host workspaceFiles service the code workbench needs.
 * `scopeOf` landed after 0.2.2, so it is optional and the resolution below
 * falls back to the services that method itself wraps.
 */
interface WorkspaceFilesService {
  scopeOf?(sessionId: string, signal?: AbortSignal): Promise<{ workspaceRoot?: string } | undefined>
}

/** Host sessions service: the live Session for one identity. */
interface SessionsService {
  get?(sessionId: string): unknown
}

/** Host sandbox policy: folds a Session's recorded cwd into its workspace root. */
interface SandboxPolicyService {
  readonly workspaceRoot?: string
  resolve?(request: { session?: unknown }): { workspaceRoot?: string } | undefined
}

/** Host persistence: the stored Session header, used when the Session is not live. */
interface SessionPersistenceService {
  stat?(sessionId: string, options?: { signal?: AbortSignal }): Promise<{ header?: { cwd?: string } } | undefined>
}

/** Host projection cache: the remembered working directory of a stored Session. */
interface SessionProjectionCacheService {
  cachedSnapshot?(header: unknown, keys: readonly string[]): { values?: { workingDirectory?: string } } | undefined
}

/** The Cordis context slice this plugin uses. */
interface HostContext {
  get(key: string): unknown
  effect(install: () => (() => void) | undefined, label?: string): () => void
  /** Event bus; absent on a stripped context, which then records no agent writes. */
  on?(event: string, listener: (...args: any[]) => unknown): () => void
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
  paths?: unknown
  settings?: unknown
  name?: unknown
  kind?: unknown
  id?: unknown
  query?: unknown
  cursor?: unknown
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

/** Read the catalog kind the market ops accept. */
function marketKindOf(value: unknown): MarketKind {
  if (value !== 'mcp' && value !== 'skill') {
    throw new CoderFileError('bad-request', 'kind must be mcp or skill')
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

  /** Non-empty string guard for every root the services below can report. */
  const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value !== ''

  /**
   * Resolve the workspace root of one Session.
   *
   * 0.2.3 answers this with `workspaceFiles.scopeOf`; 0.2.2 does not have that
   * method at all, and used to fail every write with "scopeOf is not a
   * function". The fallbacks mirror what `scopeOf` does internally: the live
   * Session plus the sandbox policy, then the stored Session's header.
   */
  const rootOf = async (sessionId: string): Promise<string> => {
    const files = ctx.get('workspaceFiles') as WorkspaceFilesService | undefined
    if (files === undefined) throw new CoderFileError('bad-request', 'The workspaceFiles service is not mounted')
    const scope = await files.scopeOf?.(sessionId)
    if (nonEmpty(scope?.workspaceRoot)) return scope.workspaceRoot

    const policy = ctx.get('sandboxPolicy') as SandboxPolicyService | undefined
    const sessions = ctx.get('sessions') as SessionsService | undefined
    const live = sessions?.get?.(sessionId)
    const resolved = live === undefined ? undefined : policy?.resolve?.({ session: live })
    if (nonEmpty(resolved?.workspaceRoot)) return resolved.workspaceRoot

    const persistence = ctx.get('sessionPersistence') as SessionPersistenceService | undefined
    const stored = await persistence?.stat?.(sessionId)
    if (stored !== undefined) {
      const cache = ctx.get('sessionProjectionCache') as SessionProjectionCacheService | undefined
      const cached = cache?.cachedSnapshot?.(stored.header, ['workingDirectory'])?.values?.workingDirectory
      const root = nonEmpty(cached) ? cached : stored.header?.cwd
      if (nonEmpty(root)) return root
      // A stored Session with no recorded cwd still lands on the default root.
      if (nonEmpty(policy?.workspaceRoot)) return policy.workspaceRoot
    }
    throw new CoderFileError('not-found', `Session ${sessionId} has no workspace`)
  }

  // ───── Agent file mutations ─────
  // The change list shows what the agent wrote, not what the folder happens to
  // contain. File tools announce their target before mutating it; the actor of
  // that intent is the tool execution, which carries the Session. Recording
  // those intents needs no Git and covers projects outside a repository.
  const tracker = new AgentChangeTracker()
  const actors = new WeakMap<object, string>()

  /** Absolute path of one filesystem intent target. */
  const intentPath = (target: unknown): string | undefined => {
    try {
      // Looked up per intent: the filesystem service may mount after this
      // plugin does, and a missing one simply records nothing.
      const fsService = ctx.get('fs') as { processPath?: (target: unknown) => string } | undefined
      const path = fsService?.processPath?.(target)
      return nonEmpty(path) ? path : undefined
    } catch {
      return undefined
    }
  }

  /** Build the handler for one kind of mutation, counting both sides. */
  const onIntent = (mode: 'write' | 'delete') => async (
    target: unknown,
    actor: unknown,
    next: () => Promise<unknown>,
  ): Promise<unknown> => {
    const sessionId = actor !== null && typeof actor === 'object' ? actors.get(actor) : undefined
    const absolute = sessionId === undefined ? undefined : intentPath(target)
    // Counted before the write, so an existing file keeps its baseline lines.
    const before = absolute === undefined ? undefined : await countFileLines(absolute)
    // The review has to show what the write replaced even when the file was not
    // open, so the first mutation keeps the text it is about to overwrite.
    const baseline = absolute === undefined || sessionId === undefined || tracker.has(sessionId, absolute)
      ? undefined
      : await readBaselineText(absolute)
    const result = await next()
    if (sessionId !== undefined && absolute !== undefined) {
      const kind: AgentChangeKind = mode === 'delete'
        ? 'deleted'
        : before === undefined ? 'added' : 'modified'
      const after = mode === 'delete' ? undefined : await countFileLines(absolute)
      tracker.record(sessionId, absolute, kind, before, after, baseline)
    }
    return result
  }

  const listeners: (() => void)[] = []
  if (ctx.on !== undefined) {
    listeners.push(ctx.on('tools/pre-execute', async (exec: unknown, next: () => Promise<unknown>) => {
      const session = (exec as { agent?: { session?: { id?: unknown } } } | undefined)?.agent?.session
      if (exec !== null && typeof exec === 'object' && typeof session?.id === 'string') {
        actors.set(exec, session.id)
      }
      return next()
    }))
    listeners.push(ctx.on('fs/write-intent', onIntent('write')))
    listeners.push(ctx.on('fs/edit-intent', onIntent('write')))
    listeners.push(ctx.on('fs/delete-intent', onIntent('delete')))
    listeners.push(ctx.on('session/disposed', (session: unknown) => {
      const id = (session as { id?: unknown } | undefined)?.id
      if (typeof id === 'string') tracker.forget(id)
    }))
    ctx.effect(() => () => { for (const off of listeners) off() }, 'dsh-coder: agent file tracking')
  }

  /** Workspace-relative form of an absolute path, when it stays inside the root. */
  const relativeTo = (root: string, absolute: string): string | undefined => {
    try {
      const rel = relative(normalize(root), normalize(absolute))
      if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined
      return rel.split(sep).join('/')
    } catch {
      return undefined
    }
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
        case 'media': {
          // Images are answered base64 so one POST stays the only transport;
          // the client turns it into a `data:` URL for its `<img>`.
          const result = await readMedia(root, requiredString(body.path, 'path'), limits)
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
        case 'vcs': {
          // Baseline probe: whether this workspace has a commit to revert to.
          respond(res, 200, { ok: true, value: await gitStatus(root) })
          return
        }
        case 'agentchanges': {
          // What the agent's file tools wrote in this Session. Paths outside
          // the workspace stay absolute, the same way the official summary
          // labels them.
          const files = tracker.list(sessionId).map((file) => {
            const path = relativeTo(root, file.path)
            return {
              path: path ?? file.path,
              absolute: path === undefined,
              kind: file.kind,
              before: file.before,
              after: file.after,
            }
          })
          respond(res, 200, { ok: true, value: { files } })
          return
        }
        case 'baseline': {
          // Text the agent's first write replaced. The editor opens a file that
          // was closed at write time against it, so the review still shows what
          // changed instead of only the newest text.
          const absolute = internals.resolveTarget(root, requiredString(body.path, 'path'), limits)
          respond(res, 200, { ok: true, value: { text: tracker.baseline(sessionId, absolute) ?? null } })
          return
        }
        case 'diffstat': {
          const paths = Array.isArray(body.paths)
            ? body.paths.filter((value): value is string => typeof value === 'string' && value !== '')
            : []
          respond(res, 200, { ok: true, value: await diffStats(root, paths) })
          return
        }
        case 'revert': {
          const paths = Array.isArray(body.paths)
            ? body.paths.filter((value): value is string => typeof value === 'string' && value !== '')
            : []
          if (paths.length === 0) throw new CoderFileError('bad-request', 'paths must name at least one file')
          respond(res, 200, { ok: true, value: { reverted: await revertPaths(root, paths) } })
          return
        }
        // ───── Coder Settings ─────
        // The dialog owns one document per workspace (`.dsh-coder/settings.json`)
        // plus the skill and rule folders below `.dsh-coder/`. None of these ops
        // touches the Host's global MCP table, skill catalog or instruction chain.
        case 'coder-get': {
          // The panel names its owner, so the settings stay visibly scoped to
          // the person whose login started this Host.
          const document = await readCoderSettings(root, limits)
          respond(res, 200, { ok: true, value: { ...document, user: userName() } })
          return
        }
        case 'coder-save': {
          const expectedVersion = typeof body.expectedVersion === 'string' ? body.expectedVersion : undefined
          respond(res, 200, { ok: true, value: await writeCoderSettings(root, body.settings, expectedVersion, limits) })
          return
        }
        case 'rules-list': {
          respond(res, 200, { ok: true, value: { rules: await listRules(root, limits) } })
          return
        }
        case 'rule-get': {
          respond(res, 200, { ok: true, value: await readRule(root, requiredString(body.path, 'path'), limits) })
          return
        }
        case 'rule-write': {
          const text = typeof body.text === 'string' ? body.text : undefined
          if (text === undefined) throw new CoderFileError('bad-request', 'text must be a string')
          const expectedVersion = typeof body.expectedVersion === 'string' ? body.expectedVersion : undefined
          respond(res, 200, { ok: true, value: await writeRule(root, requiredString(body.path, 'path'), text, expectedVersion, limits) })
          return
        }
        case 'rule-create': {
          const text = typeof body.text === 'string' ? body.text : ''
          respond(res, 200, { ok: true, value: await createRule(root, requiredString(body.name, 'name'), text, limits) })
          return
        }
        case 'rule-remove': {
          await removeRule(root, requiredString(body.path, 'path'), limits)
          respond(res, 200, { ok: true, value: {} })
          return
        }
        case 'skills-list': {
          const settings = await readCoderSettings(root, limits)
          respond(res, 200, { ok: true, value: { skills: await listSkills(root, settings.settings.skills.enabled, limits) } })
          return
        }
        case 'skill-get': {
          respond(res, 200, { ok: true, value: await readSkill(root, requiredString(body.name, 'name'), limits) })
          return
        }
        case 'skill-save': {
          const text = typeof body.text === 'string' ? body.text : undefined
          if (text === undefined) throw new CoderFileError('bad-request', 'text must be a string')
          const expectedVersion = typeof body.expectedVersion === 'string' ? body.expectedVersion : undefined
          respond(res, 200, {
            ok: true,
            value: await writeSkill(root, requiredString(body.name, 'name'), text, expectedVersion, limits),
          })
          return
        }
        case 'skill-remove': {
          await removeSkill(root, requiredString(body.name, 'name'), limits)
          respond(res, 200, { ok: true, value: {} })
          return
        }
        case 'mcp-probe': {
          const name = requiredString(body.name, 'name')
          const settings = await readCoderSettings(root, limits)
          const entry = settings.settings.mcp[name]
          if (entry === undefined) throw new CoderFileError('not-found', `MCP 服务器 ${name} 不存在`)
          respond(res, 200, { ok: true, value: await probeServer(root, entry) })
          return
        }
        case 'market-list': {
          const kind = marketKindOf(body.kind)
          const query = typeof body.query === 'string' ? body.query : ''
          const cursor = typeof body.cursor === 'string' && body.cursor !== '' ? body.cursor : undefined
          respond(res, 200, { ok: true, value: { kind, ...await listMarket(root, kind, query, cursor, limits) } })
          return
        }
        case 'market-install': {
          const kind = marketKindOf(body.kind)
          const id = requiredString(body.id, 'id')
          if (kind === 'mcp') {
            const installed = await installMcp(root, id, limits)
            respond(res, 200, { ok: true, value: { kind, name: installed.name, entry: installed.entry } })
            return
          }
          const installed = await installSkill(root, id, limits)
          respond(res, 200, { ok: true, value: { kind, ...installed } })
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
            : error.code === 'outside-workspace' || error.code === 'read-only' ? 403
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
