/**
 * The coder workbench's own configuration document.
 *
 * MCP servers, skills and rules shown in the Coder Settings dialog belong to
 * the code mode only. They are stored under `<workspace>/.dsh-coder/` instead
 * of the Host's process-wide settings, so editing them can never rewrite the
 * plain Agent mode's MCP table, skill catalog or instruction chain.
 */
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { CoderFileError, readFile, writeFile, DEFAULT_FILES_CONFIG, type CoderFilesConfig } from './files.ts'

/** Directory the coder settings live in, relative to the Session workspace. */
export const CODER_DIR = '.dsh-coder'

/** Configuration document inside {@link CODER_DIR}. */
export const SETTINGS_PATH = `${CODER_DIR}/settings.json`

/** Schema version of the document this build writes. */
export const SETTINGS_SCHEMA_VERSION = 1

/** Transports the probe and the form understand. */
export type McpTransport = 'stdio' | 'http' | 'sse'

/** One coder-private MCP server entry. */
export interface McpServerConfig {
  readonly transport: McpTransport
  readonly command?: string
  readonly url?: string
  readonly args?: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  readonly cwd?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly startupTimeoutMs?: number
  readonly enabled: boolean
}

/** The whole coder settings document. */
export interface CoderSettings {
  readonly version: typeof SETTINGS_SCHEMA_VERSION
  readonly mcp: Readonly<Record<string, McpServerConfig>>
  readonly skills: { readonly enabled: Readonly<Record<string, boolean>> }
}

/** Defaults used when the document is absent or a field was never written. */
export const DEFAULT_CODER_SETTINGS: CoderSettings = {
  version: SETTINGS_SCHEMA_VERSION,
  mcp: {},
  skills: { enabled: {} },
}

/** Bounds that keep one settings document readable and one probe affordable. */
const LIMITS = {
  servers: 64,
  nameLength: 64,
  args: 64,
  argLength: 4096,
  entries: 128,
  keyLength: 128,
  valueLength: 8192,
  timeoutMin: 1000,
  timeoutMax: 300_000,
} as const

/** Settings document plus the version its writes are checked against. */
export interface CoderSettingsRead {
  readonly settings: CoderSettings
  /** Content hash, or null when the document does not exist yet. */
  readonly version: string | null
  /** Non-fatal problems found while reading (recovered, not thrown). */
  readonly warnings: readonly string[]
}

/** Server name used as the MCP tool namespace and the settings key. */
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Reject one non-string field with a readable message. */
function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new CoderFileError('bad-request', `${field} 必须是字符串`)
  return value
}

/** Read one optional string field, refusing values that cannot be stored. */
function optionalString(value: unknown, field: string, maxLength: number = LIMITS.valueLength): string | undefined {
  if (value === undefined || value === null) return undefined
  const text = requireString(value, field)
  if (text.length > maxLength) throw new CoderFileError('bad-request', `${field} 超过 ${maxLength} 个字符`)
  return text
}

/** Read one string list, bounded in both count and item length. */
function optionalStrings(value: unknown, field: string): string[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw new CoderFileError('bad-request', `${field} 必须是字符串数组`)
  if (value.length > LIMITS.args) throw new CoderFileError('bad-request', `${field} 最多 ${LIMITS.args} 项`)
  return value.map((item, index) => {
    const text = requireString(item, `${field}[${index}]`)
    if (text.length > LIMITS.argLength) {
      throw new CoderFileError('bad-request', `${field}[${index}] 超过 ${LIMITS.argLength} 个字符`)
    }
    return text
  })
}

/** Read one string map (environment or headers), bounded in size. */
function optionalMap(value: unknown, field: string): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new CoderFileError('bad-request', `${field} 必须是键值对象`)
  }
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length > LIMITS.entries) throw new CoderFileError('bad-request', `${field} 最多 ${LIMITS.entries} 项`)
  const result: Record<string, string> = {}
  for (const [key, raw] of entries) {
    if (key === '' || key.length > LIMITS.keyLength) {
      throw new CoderFileError('bad-request', `${field} 的键长度不合法`)
    }
    const text = requireString(raw, `${field}.${key}`)
    if (text.length > LIMITS.valueLength) {
      throw new CoderFileError('bad-request', `${field}.${key} 超过 ${LIMITS.valueLength} 个字符`)
    }
    result[key] = text
  }
  return result
}

/** Validate one MCP entry and return its canonical form. */
export function validateServer(name: string, value: unknown): McpServerConfig {
  if (typeof name !== 'string' || name === '' || name.length > LIMITS.nameLength || !NAME_PATTERN.test(name)) {
    throw new CoderFileError('bad-request', `MCP 服务器名称 “${name}” 不合法（字母开头，可含 . _ -）`)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CoderFileError('bad-request', `MCP 服务器 ${name} 的配置必须是对象`)
  }
  const input = value as Record<string, unknown>
  const transport = input.transport
  if (transport !== 'stdio' && transport !== 'http' && transport !== 'sse') {
    throw new CoderFileError('bad-request', `MCP 服务器 ${name} 的 transport 必须是 stdio、http 或 sse`)
  }
  const command = optionalString(input.command, `${name}.command`, LIMITS.argLength)
  const url = optionalString(input.url, `${name}.url`, LIMITS.argLength)
  if (transport === 'stdio') {
    if (command === undefined || command.trim() === '') {
      throw new CoderFileError('bad-request', `stdio 服务器 ${name} 需要 command`)
    }
  } else {
    if (url === undefined || !/^https?:\/\//i.test(url)) {
      throw new CoderFileError('bad-request', `${transport} 服务器 ${name} 需要 http(s) 地址`)
    }
  }
  const timeout = input.startupTimeoutMs
  if (timeout !== undefined && timeout !== null) {
    if (typeof timeout !== 'number' || !Number.isFinite(timeout)
      || timeout < LIMITS.timeoutMin || timeout > LIMITS.timeoutMax) {
      throw new CoderFileError('bad-request', `${name}.startupTimeoutMs 必须在 ${LIMITS.timeoutMin}–${LIMITS.timeoutMax} 之间`)
    }
  }
  const args = optionalStrings(input.args, `${name}.args`)
  const env = optionalMap(input.env, `${name}.env`)
  const cwd = optionalString(input.cwd, `${name}.cwd`, LIMITS.argLength)
  const headers = optionalMap(input.headers, `${name}.headers`)
  return {
    transport,
    ...command === undefined ? {} : { command },
    ...url === undefined ? {} : { url },
    ...args === undefined ? {} : { args },
    ...env === undefined ? {} : { env },
    ...cwd === undefined ? {} : { cwd },
    ...headers === undefined ? {} : { headers },
    ...timeout === undefined || timeout === null ? {} : { startupTimeoutMs: timeout },
    enabled: input.enabled !== false,
  }
}

/**
 * Validate a whole settings document, dropping nothing silently.
 * @param value - parsed JSON or the payload of a write.
 * @returns the canonical document.
 * @throws CoderFileError when a field is out of contract.
 */
export function validateSettings(value: unknown): CoderSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new CoderFileError('bad-request', '设置必须是 JSON 对象')
  }
  const input = value as Record<string, unknown>
  const mcpInput = input.mcp ?? {}
  if (typeof mcpInput !== 'object' || mcpInput === null || Array.isArray(mcpInput)) {
    throw new CoderFileError('bad-request', 'mcp 必须是服务器名到配置的对象')
  }
  const entries = Object.entries(mcpInput as Record<string, unknown>)
  if (entries.length > LIMITS.servers) {
    throw new CoderFileError('bad-request', `MCP 服务器最多 ${LIMITS.servers} 个`)
  }
  const mcp: Record<string, McpServerConfig> = {}
  for (const [name, entry] of entries) mcp[name] = validateServer(name, entry)

  const skillsInput = input.skills ?? {}
  if (typeof skillsInput !== 'object' || skillsInput === null || Array.isArray(skillsInput)) {
    throw new CoderFileError('bad-request', 'skills 必须是对象')
  }
  const enabledInput = (skillsInput as Record<string, unknown>).enabled ?? {}
  if (typeof enabledInput !== 'object' || enabledInput === null || Array.isArray(enabledInput)) {
    throw new CoderFileError('bad-request', 'skills.enabled 必须是技能名到布尔值的对象')
  }
  const enabled: Record<string, boolean> = {}
  for (const [name, flag] of Object.entries(enabledInput as Record<string, unknown>)) {
    if (name === '' || name.length > LIMITS.nameLength) {
      throw new CoderFileError('bad-request', 'skills.enabled 的技能名不合法')
    }
    if (typeof flag !== 'boolean') throw new CoderFileError('bad-request', `skills.enabled.${name} 必须是布尔值`)
    enabled[name] = flag
  }
  return { version: SETTINGS_SCHEMA_VERSION, mcp, skills: { enabled } }
}

/** Absolute path of the settings document inside a workspace root. */
export function settingsPathOf(root: string): string {
  return join(root, CODER_DIR, 'settings.json')
}

/**
 * Read the document, filling defaults for anything absent.
 *
 * A malformed document is reported as a warning instead of failing the dialog:
 * the user still needs the UI to repair it, and an unreadable settings file
 * must not lock the whole workbench out of its settings.
 * @param root - Session workspace root.
 * @param config - file size and containment limits.
 * @returns the document plus the version its writes are checked against.
 */
export async function readCoderSettings(
  root: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<CoderSettingsRead> {
  const absolute = settingsPathOf(root)
  const stat = await fs.lstat(absolute).catch(() => undefined)
  if (stat === undefined) return { settings: DEFAULT_CODER_SETTINGS, version: null, warnings: [] }
  const file = await readFile(root, SETTINGS_PATH, { ...config, maxFileBytes: Math.min(config.maxFileBytes, 2 * 1024 * 1024) })
  try {
    return { settings: validateSettings(JSON.parse(file.text)), version: file.version, warnings: [] }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      settings: DEFAULT_CODER_SETTINGS,
      version: file.version,
      warnings: [`设置文件无法解析，已按默认值显示：${message}`],
    }
  }
}

/**
 * Validate and atomically persist the document.
 * @param root - Session workspace root.
 * @param value - candidate document from the dialog.
 * @param expectedVersion - version the dialog read, or undefined to create.
 * @param config - file size and containment limits.
 * @returns the canonical document and its new version.
 */
export async function writeCoderSettings(
  root: string,
  value: unknown,
  expectedVersion: string | undefined,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ settings: CoderSettings, version: string }> {
  const settings = validateSettings(value)
  const text = `${JSON.stringify(settings, null, 2)}\n`
  const result = await writeFile(root, SETTINGS_PATH, text, expectedVersion, config)
  return { settings, version: result.version }
}
