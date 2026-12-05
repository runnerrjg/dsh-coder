/**
 * Parse the JSON people copy from an MCP server's introduction page.
 *
 * The common shapes are `{ "mcpServers": { name: entry } }` (Claude Desktop and
 * most READMEs) and a bare `{ name: entry }` map. Comments are tolerated
 * because documentation examples ship with `//` lines.
 */
import type { McpServerConfig, McpTransport } from './api.ts'

/** One entry parsed out of the pasted document. */
export interface ParsedMcpServer {
  readonly name: string
  readonly entry: McpServerConfig
}

/** Placeholder shown in the empty paste box. */
export const MCP_JSON_EXAMPLE = `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]
    }
  }
}`

/** Depth marker for nested structures, used by the error text. */
type Json = unknown

/** Remove `//` and `/* *\/` comments without touching string contents. */
function stripComments(text: string): string {
  let out = ''
  let index = 0
  let inString = false
  let escaped = false
  while (index < text.length) {
    const char = text[index]
    const next = text[index + 1]
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      index += 1
      continue
    }
    if (char === '"') {
      inString = true
      out += char
      index += 1
      continue
    }
    if (char === '/' && next === '/') {
      while (index < text.length && text[index] !== '\n') index += 1
      continue
    }
    if (char === '/' && next === '*') {
      index += 2
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1
      index += 2
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** Whether a value looks like one server entry rather than a name map. */
function isEntry(value: Json): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return 'command' in record || 'url' in record || 'serverUrl' in record || 'type' in record
}

/** Read an optional string field. */
function textOf(value: Json): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** Read a string list. */
function argsOf(value: Json): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result = value.filter((item): item is string => typeof item === 'string')
  return result.length === 0 ? undefined : result
}

/** Read a string map, stringifying numbers and booleans. */
function mapOf(value: Json): Record<string, string> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const result: Record<string, string> = {}
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'string') result[key] = raw
    else if (typeof raw === 'number' || typeof raw === 'boolean') result[key] = String(raw)
  }
  return Object.keys(result).length === 0 ? undefined : result
}

/** Folder name the settings document accepts. */
function keyOf(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 64)
  return cleaned === '' ? 'mcp-server' : cleaned
}

/** Convert one pasted entry into the stored shape. */
function entryOf(name: string, value: Record<string, unknown>): McpServerConfig {
  const command = textOf(value.command)
  const url = textOf(value.url) ?? textOf(value.serverUrl)
  const declared = textOf(value.type) ?? textOf(value.transport)
  const transport: McpTransport | undefined = declared === 'stdio' || declared === 'http' || declared === 'sse'
    ? declared
    : undefined
  if (command === undefined && url === undefined) {
    throw new Error(`服务器 “${name}” 既没有 command 也没有 url`)
  }
  const args = argsOf(value.args)
  const env = mapOf(value.env)
  const headers = mapOf(value.headers)
  const cwd = textOf(value.cwd)
  const timeout = typeof value.startupTimeoutMs === 'number'
    ? value.startupTimeoutMs
    : typeof value.timeout === 'number' ? value.timeout : undefined
  const enabled = value.enabled !== false && value.disabled !== true

  const base = {
    ...timeout === undefined ? {} : { startupTimeoutMs: timeout },
    enabled,
  }
  if (command !== undefined) {
    if (transport !== undefined && transport !== 'stdio') {
      throw new Error(`服务器 “${name}” 声明为 ${transport}，但只提供了 command`)
    }
    return {
      ...base,
      transport: 'stdio',
      command,
      ...args === undefined ? {} : { args },
      ...env === undefined ? {} : { env },
      ...cwd === undefined ? {} : { cwd },
    }
  }
  const resolved: McpTransport = transport === 'sse' ? 'sse' : 'http'
  return {
    ...base,
    transport: resolved,
    url: url as string,
    ...args === undefined ? {} : { args },
    ...headers === undefined ? {} : { headers },
  }
}

/**
 * Parse a pasted MCP configuration.
 * @param text - JSON, optionally carrying `//` comments.
 * @returns one entry per configured server.
 * @throws Error with a message meant for the user.
 */
export function parseMcpJson(text: string): ParsedMcpServer[] {
  const stripped = stripComments(text).trim()
  if (stripped === '') throw new Error('输入为空，请粘贴 MCP 配置 JSON')
  let parsed: Json
  try {
    parsed = JSON.parse(stripped)
  } catch (error) {
    throw new Error(`JSON 解析失败：${error instanceof Error ? error.message : String(error)}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('根节点必须是 JSON 对象')
  }
  const root = parsed as Record<string, unknown>
  const candidate = root.mcpServers ?? root.mcp ?? root.servers
  if (candidate !== undefined && (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate))) {
    throw new Error('mcpServers 必须是服务器名到配置的对象')
  }
  const map: Record<string, unknown> = candidate !== undefined
    ? (isEntry(candidate) ? { default: candidate as unknown as Record<string, unknown> } : candidate as Record<string, unknown>)
    : isEntry(parsed) ? { default: parsed } : root
  const entries = Object.entries(map)
  if (entries.length === 0) throw new Error('没有找到服务器配置，请粘贴包含 mcpServers 的 JSON')
  const result: ParsedMcpServer[] = []
  const seen = new Set<string>()
  for (const [rawName, rawEntry] of entries) {
    if (isEntry(rawEntry) === false) {
      throw new Error(`服务器 “${rawName}” 的配置必须是对象`)
    }
    const name = keyOf(rawName)
    if (seen.has(name)) throw new Error(`服务器名 “${name}” 重复，请修改后再导入`)
    seen.add(name)
    result.push({ name, entry: entryOf(rawName, rawEntry as Record<string, unknown>) })
  }
  return result
}
