/**
 * Connectivity probe for one coder-private MCP server.
 *
 * The probe speaks just enough of the protocol to prove a server is usable:
 * `initialize`, the `initialized` notification, then `tools/list`. It never
 * registers anything with the Host's `mcpManager`, because that manager's
 * servers are process-wide and would leak into the plain Agent mode.
 *
 * Nothing from the entry (environment, headers) is logged or echoed back: the
 * answer only carries the stage, a tool count and the names of the tools.
 */
import { spawn } from 'node:child_process'
import { CoderFileError, DEFAULT_FILES_CONFIG, internals } from './files.ts'
import type { McpServerConfig } from './coderConfig.ts'

/** Ceiling for one probe, regardless of what the entry asks for. */
const PROBE_CEILING_MS = 15_000

/** Default when the entry sets no timeout. */
const PROBE_DEFAULT_MS = 5_000

/** Largest number of response bytes the probe will buffer. */
const MAX_RESPONSE_BYTES = 256 * 1024

/** MCP revision this client claims; servers negotiate what they support. */
const PROTOCOL_VERSION = '2024-11-05'

/** Outcome of one probe. */
export interface ProbeResult {
  readonly ok: boolean
  readonly stage: 'initialize' | 'tools'
  readonly tools?: readonly string[]
  readonly durationMs: number
  /** Failure detail, or a short note on success. */
  readonly message: string
}

/** One JSON-RPC message the probe sends. */
interface RpcRequest {
  readonly jsonrpc: '2.0'
  readonly id: number
  readonly method: string
  readonly params: Record<string, unknown>
}

/**
 * Resolve the working directory of a stdio server, refusing escapes.
 *
 * The settings form accepts a relative folder; an absolute one is only
 * accepted inside the workspace, and `..` is normalized before the check.
 */
function cwdOf(workspaceRoot: string, cwd: string | undefined): string {
  if (cwd === undefined || cwd.trim() === '') return workspaceRoot
  return internals.resolveTarget(workspaceRoot, cwd.trim(), DEFAULT_FILES_CONFIG)
}

/** Extract tool names from a `tools/list` result of unknown shape. */
function toolNames(result: unknown): string[] {
  const tools = (result as { tools?: unknown } | undefined)?.tools
  if (!Array.isArray(tools)) return []
  return tools
    .map(tool => (tool as { name?: unknown } | undefined)?.name)
    .filter((name): name is string => typeof name === 'string')
}

/** Parse one SSE frame list into the JSON payloads it carries. */
function parseSse(text: string): unknown[] {
  const payloads: unknown[] = []
  for (const block of text.split(/\n\n/)) {
    const data = block.split('\n')
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim())
      .join('\n')
    if (data === '') continue
    try {
      payloads.push(JSON.parse(data))
    } catch (_malformed) {
      // A partial frame at the chunk boundary is simply ignored; the caller
      // keeps reading until the deadline.
    }
  }
  return payloads
}

/** Read a response body as JSON, falling back to SSE frames. */
async function readBody(response: Response): Promise<{ payloads: unknown[], sessionId?: string }> {
  const sessionId = response.headers.get('mcp-session-id') ?? undefined
  const contentType = response.headers.get('content-type') ?? ''
  const text = await response.text()
  if (text.length > MAX_RESPONSE_BYTES) throw new Error('响应体超过 256 KB')
  if (contentType.includes('text/event-stream')) return { payloads: parseSse(text), ...sessionId === undefined ? {} : { sessionId } }
  try {
    return { payloads: [JSON.parse(text)], ...sessionId === undefined ? {} : { sessionId } }
  } catch (_notJson) {
    return { payloads: parseSse(text), ...sessionId === undefined ? {} : { sessionId } }
  }
}

/** Pick the JSON-RPC answer for one request id out of a payload list. */
function answerOf(payloads: unknown[], id: number): { result?: unknown, error?: unknown } {
  for (const payload of payloads) {
    const message = payload as { id?: unknown, result?: unknown, error?: unknown } | undefined
    if (message?.id !== id) continue
    return { ...message.result === undefined ? {} : { result: message.result }, ...message.error === undefined ? {} : { error: message.error } }
  }
  return {}
}

/** Turn a JSON-RPC error into a readable line without leaking payloads. */
function errorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | undefined)?.message
  return typeof message === 'string' && message !== '' ? message : '服务器返回了错误'
}

/**
 * Probe one HTTP(S) MCP endpoint with the same handshake as stdio.
 * @param url - endpoint the entry declares.
 * @param headers - extra request headers.
 * @param timeoutMs - overall deadline.
 */
async function probeHttp(
  url: string,
  headers: Readonly<Record<string, string>>,
  timeoutMs: number,
): Promise<{ tools: string[] }> {
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), timeoutMs)
  const requestHeaders: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...headers,
  }
  try {
    const init = await fetch(url, {
      method: 'POST',
      headers: requestHeaders,
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'dsh-coder', version: '0.1.0' },
        },
      }),
    })
    if (!init.ok) throw new Error(`initialize 返回 HTTP ${init.status}`)
    const first = await readBody(init)
    const initAnswer = answerOf(first.payloads, 1)
    if (initAnswer.error !== undefined) throw new Error(`initialize 失败：${errorMessage(initAnswer.error)}`)
    if (initAnswer.result === undefined) throw new Error('initialize 没有返回结果')

    const sessionHeaders: Record<string, string> = first.sessionId === undefined
      ? requestHeaders
      : { ...requestHeaders, 'mcp-session-id': first.sessionId }
    const list = await fetch(url, {
      method: 'POST',
      headers: sessionHeaders,
      signal: controller.signal,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    })
    if (!list.ok) throw new Error(`tools/list 返回 HTTP ${list.status}`)
    const second = await readBody(list)
    const listAnswer = answerOf(second.payloads, 2)
    if (listAnswer.error !== undefined) throw new Error(`tools/list 失败：${errorMessage(listAnswer.error)}`)
    return { tools: toolNames(listAnswer.result) }
  } finally {
    clearTimeout(deadline)
  }
}

/**
 * Probe a stdio MCP server: spawn, handshake, list tools, then kill.
 * @param command - executable from the entry.
 * @param args - arguments from the entry.
 * @param env - additional environment variables.
 * @param cwd - working directory, inside the workspace.
 * @param timeoutMs - overall deadline.
 */
function probeStdio(
  command: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  cwd: string,
  timeoutMs: number,
): Promise<{ tools: string[] }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd,
      env: { ...process.env, ...env },
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let buffer = ''
    let total = 0
    let settled = false
    const pending = new Map<number, (payload: { result?: unknown, error?: unknown }) => void>()

    const finish = (error?: Error, tools?: string[]): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { child.kill('SIGKILL') } catch (_alreadyGone) { /* nothing to reap */ }
      if (error !== undefined) reject(error)
      else resolve({ tools: tools ?? [] })
    }

    const timer = setTimeout(() => finish(new Error('探活超时')), timeoutMs)

    const send = (message: RpcRequest): void => {
      child.stdin.write(`${JSON.stringify(message)}\n`)
    }

    const onLine = (line: string): void => {
      const trimmed = line.trim()
      if (trimmed === '') return
      let payload: { id?: unknown, result?: unknown, error?: unknown }
      try {
        payload = JSON.parse(trimmed) as typeof payload
      } catch (_notJson) {
        return
      }
      if (typeof payload.id !== 'number') return
      const waiter = pending.get(payload.id)
      if (waiter === undefined) return
      pending.delete(payload.id)
      waiter({
        ...payload.result === undefined ? {} : { result: payload.result },
        ...payload.error === undefined ? {} : { error: payload.error },
      })
    }

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      total += Buffer.byteLength(chunk)
      if (total > MAX_RESPONSE_BYTES) {
        finish(new Error('服务器输出超过 256 KB'))
        return
      }
      buffer += chunk
      for (;;) {
        const newline = buffer.indexOf('\n')
        if (newline < 0) break
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        onLine(line)
      }
    })
    child.stderr.setEncoding('utf8')
    // Stderr is drained but never surfaced: it routinely carries environment.
    child.stderr.on('data', () => {})
    child.on('error', (error: Error) => finish(new Error(`无法启动 ${command}：${error.message}`)))
    child.on('exit', (code) => {
      if (settled) return
      finish(new Error(`服务器在握手前退出（code ${code ?? 'null'}）`))
    })

    const call = (id: number, method: string, params: Record<string, unknown>, deadlineMs: number): Promise<{ result?: unknown, error?: unknown }> => new Promise((resolveCall, rejectCall) => {
      const timeout = setTimeout(() => {
        pending.delete(id)
        rejectCall(new Error(`${method} 超时`))
      }, deadlineMs)
      pending.set(id, (payload) => {
        clearTimeout(timeout)
        resolveCall(payload)
      })
      send({ jsonrpc: '2.0', id, method, params })
    })

    void (async () => {
      try {
        const init = await call(1, 'initialize', {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'dsh-coder', version: '0.1.0' },
        }, timeoutMs)
        if (init.error !== undefined) throw new Error(`initialize 失败：${errorMessage(init.error)}`)
        if (init.result === undefined) throw new Error('initialize 没有返回结果')
        // The notification has no id and expects no answer.
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
        const list = await call(2, 'tools/list', {}, timeoutMs)
        if (list.error !== undefined) throw new Error(`tools/list 失败：${errorMessage(list.error)}`)
        finish(undefined, toolNames(list.result))
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)))
      }
    })()
  })
}

/**
 * Probe one configured server.
 * @param workspaceRoot - Session workspace root, used for stdio cwd checks.
 * @param entry - the stored server settings.
 * @returns the stage outcome and the tools the server advertises.
 */
export async function probeServer(workspaceRoot: string, entry: McpServerConfig): Promise<ProbeResult> {
  const started = Date.now()
  const timeoutMs = Math.min(entry.startupTimeoutMs ?? PROBE_DEFAULT_MS, PROBE_CEILING_MS)
  try {
    if (entry.transport === 'stdio') {
      if (entry.command === undefined) throw new CoderFileError('bad-request', 'stdio 服务器缺少 command')
      const { tools } = await probeStdio(entry.command, entry.args ?? [], entry.env ?? {}, cwdOf(workspaceRoot, entry.cwd), timeoutMs)
      return {
        ok: true,
        stage: 'tools',
        tools,
        durationMs: Date.now() - started,
        message: `已连接，发现 ${tools.length} 个工具`,
      }
    }
    if (entry.url === undefined) throw new CoderFileError('bad-request', `${entry.transport} 服务器缺少 url`)
    const { tools } = await probeHttp(entry.url, entry.headers ?? {}, timeoutMs)
    return {
      ok: true,
      stage: 'tools',
      tools,
      durationMs: Date.now() - started,
      message: `已连接，发现 ${tools.length} 个工具`,
    }
  } catch (error) {
    const message = error instanceof CoderFileError
      ? error.message
      : error instanceof Error
        ? error.name === 'AbortError' ? '探活超时' : error.message
        : String(error)
    return {
      ok: false,
      stage: 'initialize',
      durationMs: Date.now() - started,
      message,
    }
  }
}
