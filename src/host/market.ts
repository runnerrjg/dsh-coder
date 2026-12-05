/**
 * The two catalogs the Coder Settings dialog can download from.
 *
 * The addresses are the ones dsh's own ecosystem uses: the official MCP
 * registry, and the ClawHub skill catalog that `dsh-skills-mcp-manager` reads.
 * Installing never writes the Host's process-wide MCP table or the Agent skill
 * catalogs; both land beside the hand-written entries in `.dsh-coder/`.
 */
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { CoderFileError } from './files.ts'
import type { CoderFilesConfig } from './files.ts'
import { DEFAULT_FILES_CONFIG } from './files.ts'
import { readCoderSettings, writeCoderSettings } from './coderConfig.ts'
import type { CoderSettings, McpServerConfig, McpTransport } from './coderConfig.ts'
import { writeSkill } from './skills.ts'

/** Catalogs the dialog knows how to browse. */
export type MarketKind = 'mcp' | 'skill'

/** Official MCP registry, the source `dsh-mcp-connectors` reads. */
export const MCP_MARKET_URL = 'https://registry.modelcontextprotocol.io/v0/servers'

/** ClawHub skill catalog, the source `dsh-skills-mcp-manager` reads. */
export const SKILL_MARKET_URL = 'https://clawhub.ai/api/v1/skills'

/** Search endpoint for the skill catalog. */
const SKILL_SEARCH_URL = 'https://clawhub.ai/api/v1/search'

/** One environment variable a registry server asks for. */
export interface MarketEnvVar {
  readonly name: string
  readonly description?: string
  readonly required: boolean
  readonly secret: boolean
  readonly default?: string
}

/** One normalized catalog row, identical in shape for both kinds. */
export interface MarketEntry {
  readonly id: string
  readonly kind: MarketKind
  readonly name: string
  /** Folder/server key the install would use. */
  readonly slug: string
  readonly description: string
  readonly version?: string
  readonly source: string
  readonly homepage?: string
  readonly author?: string
  readonly downloads?: number
  readonly transport?: McpTransport
  readonly command?: string
  readonly args?: readonly string[]
  readonly url?: string
  readonly env?: readonly MarketEnvVar[]
  /** Catalog categories, used for the filter chips. */
  readonly categories?: readonly string[]
  /** Installed server key, or `true` for an installed skill. */
  readonly installed?: string | true
}

/** One page of a catalog. */
export interface MarketPage {
  readonly entries: readonly MarketEntry[]
  readonly nextCursor: string | null
}

/** Timeout for one catalog request. */
const REQUEST_TIMEOUT_MS = 15_000

/** Largest catalog response the Host will read. */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

/** Rows requested per page. */
const PAGE_SIZE = 30

/** Fetch one catalog URL and parse JSON, bounded in time and size. */
async function fetchJson(url: string): Promise<Record<string, unknown>> {
  const timer = new AbortController()
  const deadline = setTimeout(() => timer.abort(), REQUEST_TIMEOUT_MS)
  let response: Response
  let text: string
  try {
    try {
      response = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'dsh-coder' },
        signal: timer.signal,
      })
    } catch (error) {
      throw new CoderFileError('bad-request', `无法连接市场：${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) throw new CoderFileError('bad-request', `市场返回 HTTP ${response.status}`)
    text = await response.text()
  } finally {
    clearTimeout(deadline)
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
    throw new CoderFileError('too-large', '市场响应超过 2 MB')
  }
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch (_notJson) {
    throw new CoderFileError('bad-request', '市场返回的不是 JSON')
  }
}

/** Read one string field from an unknown record. */
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** Read one record field from an unknown value. */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

/** Turn a registry name into a settings key the dialog accepts. */
export function marketSlug(registryName: string): string {
  const tail = registryName.split('/').pop() ?? registryName
  const cleaned = tail.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 64)
  return cleaned === '' ? 'mcp-server' : cleaned
}

/** A key not yet taken, or the existing key holding the same endpoint. */
function installKey(mcp: CoderSettings['mcp'], base: string, entry: McpServerConfig): string {
  // Two npm servers share `npx` as their command, so the arguments are part of
  // the identity; matching on the command alone would treat them as one.
  const sameArgs = (candidate: McpServerConfig): boolean =>
    JSON.stringify(candidate.args ?? []) === JSON.stringify(entry.args ?? [])
  const same = (candidate: McpServerConfig | undefined): boolean => candidate !== undefined
    && candidate.transport === entry.transport
    && candidate.command === entry.command
    && candidate.url === entry.url
    && sameArgs(candidate)
  if (same(mcp[base])) return base
  if (mcp[base] === undefined) return base
  for (let index = 2; index < 100; index += 1) {
    const key = `${base}-${index}`
    if (mcp[key] === undefined) return key
    if (same(mcp[key])) return key
  }
  throw new CoderFileError('bad-request', `无法为 ${base} 找到空闲的服务器名`)
}

/** Normalize one registry package into a stdio entry. */
function stdioEntryOf(pkg: Record<string, unknown>): Partial<McpServerConfig> | undefined {
  const identifier = text(pkg.identifier)
  if (identifier === undefined) return undefined
  const hint = text(pkg.runtimeHint) ?? 'npx'
  const runtimeArgs = Array.isArray(pkg.runtimeArguments)
    ? pkg.runtimeArguments.map(arg => text(objectOf(arg)?.value)).filter((arg): arg is string => arg !== undefined)
    : []
  const env: Record<string, string> = {}
  if (Array.isArray(pkg.environmentVariables)) {
    for (const raw of pkg.environmentVariables) {
      const variable = objectOf(raw)
      const name = text(variable?.name)
      if (name === undefined) continue
      env[name] = text(variable?.default) ?? ''
    }
  }
  return {
    transport: 'stdio',
    command: hint,
    args: [...runtimeArgs, identifier],
    ...Object.keys(env).length === 0 ? {} : { env },
  }
}

/** Normalize the first usable remote into an http/sse entry. */
function remoteEntryOf(remotes: unknown): Partial<McpServerConfig> | undefined {
  if (!Array.isArray(remotes)) return undefined
  for (const raw of remotes) {
    const remote = objectOf(raw)
    const url = text(remote?.url)
    if (url === undefined || !/^https?:\/\//i.test(url)) continue
    const transport: McpTransport = remote?.type === 'sse' ? 'sse' : 'http'
    return { transport, url }
  }
  return undefined
}

/** Environment variables a registry package asks for. */
function envOf(pkg: Record<string, unknown> | undefined): MarketEnvVar[] {
  if (pkg === undefined || !Array.isArray(pkg.environmentVariables)) return []
  const result: MarketEnvVar[] = []
  for (const raw of pkg.environmentVariables) {
    const variable = objectOf(raw)
    const name = text(variable?.name)
    if (name === undefined) continue
    result.push({
      name,
      ...text(variable?.description) === undefined ? {} : { description: text(variable?.description) },
      required: variable?.isRequired === true,
      secret: variable?.isSecret === true,
      ...text(variable?.default) === undefined ? {} : { default: text(variable?.default) },
    })
  }
  return result
}

/** Find the installed key holding one catalog entry, if any. */
function installedNameOf(
  mcp: CoderSettings['mcp'],
  entry: { transport?: McpTransport, command?: string, args?: readonly string[], url?: string },
): string | undefined {
  for (const [key, candidate] of Object.entries(mcp)) {
    if (candidate.transport !== entry.transport) continue
    if (entry.transport === 'stdio') {
      if (candidate.command !== entry.command) continue
      if (JSON.stringify(candidate.args ?? []) !== JSON.stringify(entry.args ?? [])) continue
      return key
    }
    if (candidate.url === entry.url) return key
  }
  return undefined
}

/** Normalize one registry server row. */
function mcpEntryOf(server: Record<string, unknown>, mcp: CoderSettings['mcp']): MarketEntry | undefined {
  const name = text(server.name)
  if (name === undefined) return undefined
  const packages = Array.isArray(server.packages) ? server.packages.map(objectOf) : []
  const pkg = packages.find(candidate => text(candidate?.registryType) === 'npm') ?? packages[0]
  const fromPackage = pkg === undefined ? undefined : stdioEntryOf(pkg)
  const fromRemote = remoteEntryOf(server.remotes)
  const endpoint = fromRemote ?? fromPackage
  if (endpoint === undefined) return undefined
  const slug = marketSlug(name)
  const repo = objectOf(server.repository)
  const env = envOf(pkg)
  const installed = installedNameOf(mcp, endpoint)
  return {
    id: name,
    kind: 'mcp',
    name: text(server.title) ?? name,
    slug,
    description: text(server.description) ?? '',
    ...text(server.version) === undefined ? {} : { version: text(server.version) },
    source: 'MCP Registry',
    ...text(server.websiteUrl) === undefined ? {} : { homepage: text(server.websiteUrl) },
    ...text(repo?.url) === undefined ? {} : { author: text(repo?.url) },
    ...endpoint.transport === undefined ? {} : { transport: endpoint.transport },
    ...endpoint.command === undefined ? {} : { command: endpoint.command },
    ...endpoint.args === undefined ? {} : { args: endpoint.args },
    ...endpoint.url === undefined ? {} : { url: endpoint.url },
    ...env.length === 0 ? {} : { env },
    ...installed === undefined ? {} : { installed },
  }
}

/** Whether a skill folder already exists in the coder catalog. */
async function skillInstalled(root: string, slug: string): Promise<boolean> {
  const stat = await fs.lstat(join(root, '.dsh-coder/skills', slug, 'SKILL.md')).catch(() => undefined)
  return stat?.isFile() === true
}

/** Normalize one skill row from either list or search. */
function skillEntryOf(item: Record<string, unknown>, slug: string): MarketEntry {
  const stats = objectOf(item.stats)
  const install = objectOf(item.install)
  const reference = text(install?.reference)
  const canonical = text(objectOf(item.links)?.canonical) ?? text(item.canonicalUrl)
  const resolved = reference?.split('/').pop() ?? canonical?.split('/').pop() ?? slug
  const tags = objectOf(item.tags)
  const categories = Array.isArray(item.categories)
    ? item.categories.filter((value): value is string => typeof value === 'string' && value !== '')
    : []
  return {
    id: resolved,
    kind: 'skill',
    name: text(item.displayName) ?? resolved,
    slug: resolved,
    description: text(item.summary) ?? text(item.description) ?? '',
    ...text(tags?.latest) === undefined ? {} : { version: text(tags?.latest) },
    source: 'ClawHub',
    ...categories.length === 0 ? {} : { categories },
    ...text(objectOf(item.owner)?.handle) === undefined ? {} : { author: text(objectOf(item.owner)?.handle) },
    ...typeof stats?.downloads === 'number' ? { downloads: stats.downloads } : typeof item.downloads === 'number' ? { downloads: item.downloads } : {},
  }
}

/** Browse the MCP catalog, folding the installed state in. */
async function listMcp(root: string, query: string, cursor: string | undefined, config: CoderFilesConfig): Promise<MarketPage> {
  const settings = await readCoderSettings(root, config)
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) })
  if (query !== '') params.set('search', query)
  if (cursor !== undefined && cursor !== '') params.set('cursor', cursor)
  const body = await fetchJson(`${MCP_MARKET_URL}?${params.toString()}`)
  const rows = Array.isArray(body.servers) ? body.servers : []
  const entries: MarketEntry[] = []
  for (const raw of rows) {
    const server = objectOf(objectOf(raw)?.server)
    if (server === undefined) continue
    const entry = mcpEntryOf(server, settings.settings.mcp)
    if (entry !== undefined) entries.push(entry)
  }
  const nextCursor = text(objectOf(body.metadata)?.nextCursor) ?? null
  return { entries, nextCursor }
}

/** Browse the skill catalog; an empty query lists what is trending. */
async function listSkills(root: string, query: string, cursor: string | undefined): Promise<MarketPage> {
  const body = query === ''
    ? await fetchJson(`${SKILL_MARKET_URL}?limit=${String(PAGE_SIZE)}${cursor === undefined || cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`}`)
    : await fetchJson(`${SKILL_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=${String(PAGE_SIZE)}`)
  const rows = Array.isArray(body.items) ? body.items : Array.isArray(body.results) ? body.results : []
  const entries: MarketEntry[] = []
  for (const raw of rows) {
    const item = objectOf(raw)
    if (item === undefined) continue
    const slug = text(item.slug) ?? text(objectOf(item.install)?.reference)?.split('/').pop()
    if (slug === undefined) continue
    const entry = skillEntryOf(item, slug)
    entries.push((await skillInstalled(root, entry.slug)) ? { ...entry, installed: true } : entry)
  }
  const nextCursor = text(objectOf(body.metadata)?.nextCursor) ?? text(body.nextCursor) ?? null
  return { entries, nextCursor }
}

/**
 * Browse one catalog.
 * @param root - Session workspace root.
 * @param kind - which catalog to read.
 * @param query - free-text search; empty lists what is trending.
 * @param cursor - opaque cursor from the previous page.
 * @param config - file limits.
 * @returns one page of normalized entries.
 */
export async function listMarket(
  root: string,
  kind: MarketKind,
  query: string,
  cursor: string | undefined,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<MarketPage> {
  if (kind === 'mcp') return listMcp(root, query.trim(), cursor, config)
  return listSkills(root, query.trim(), cursor)
}

/** Turn a catalog server row into a stored entry. */
function serverEntryOf(server: Record<string, unknown>): McpServerConfig {
  const packages = Array.isArray(server.packages) ? server.packages.map(objectOf) : []
  const pkg = packages.find(candidate => text(candidate?.registryType) === 'npm') ?? packages[0]
  const endpoint = remoteEntryOf(server.remotes) ?? (pkg === undefined ? undefined : stdioEntryOf(pkg))
  if (endpoint === undefined) throw new CoderFileError('bad-request', '这个服务器没有可安装的传输方式')
  const env = endpoint.env ?? {}
  const required = envOf(pkg).some(variable => variable.required)
  return {
    transport: endpoint.transport ?? 'stdio',
    ...endpoint.command === undefined ? {} : { command: endpoint.command },
    ...endpoint.args === undefined ? {} : { args: endpoint.args },
    ...endpoint.url === undefined ? {} : { url: endpoint.url },
    ...Object.keys(env).length === 0 ? {} : { env },
    // A required secret or bucket name cannot be guessed: install it stopped so
    // the user fills the fields before the first probe.
    enabled: !required,
  }
}

/** Find one registry server by exact name. */
async function findServer(name: string): Promise<Record<string, unknown>> {
  const body = await fetchJson(`${MCP_MARKET_URL}?limit=100&search=${encodeURIComponent(name)}`)
  const rows = Array.isArray(body.servers) ? body.servers : []
  for (const raw of rows) {
    const server = objectOf(objectOf(raw)?.server)
    if (server !== undefined && text(server.name) === name) return server
  }
  throw new CoderFileError('not-found', `市场里没有 ${name}`)
}

/**
 * Install one MCP server into the coder document.
 * @param root - Session workspace root.
 * @param id - registry server name.
 * @param config - file limits.
 * @returns the key it was stored under.
 */
export async function installMcp(
  root: string,
  id: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ name: string, entry: McpServerConfig }> {
  const server = await findServer(id)
  const entry = serverEntryOf(server)
  const document = await readCoderSettings(root, config)
  const name = installKey(document.settings.mcp, marketSlug(id), entry)
  const existing = document.settings.mcp[name]
  if (existing !== undefined && JSON.stringify(existing) === JSON.stringify(entry)) return { name, entry: existing }
  const saved = await writeCoderSettings(root, {
    ...document.settings,
    mcp: { ...document.settings.mcp, [name]: entry },
  }, document.version ?? undefined, config)
  return { name, entry: saved.settings.mcp[name] ?? entry }
}

/** Latest version of one ClawHub skill. */
async function latestSkillVersion(slug: string): Promise<string | undefined> {
  const body = await fetchJson(`${SKILL_MARKET_URL}/${encodeURIComponent(slug)}`)
  const skill = objectOf(body.skill) ?? body
  return text(objectOf(skill.latestVersion)?.version) ?? text(objectOf(body.latestVersion)?.version)
}

/**
 * Download one skill's SKILL.md into the coder catalog.
 * @param root - Session workspace root.
 * @param slug - ClawHub skill slug.
 * @param config - file limits.
 * @returns the folder name and the saved document.
 */
export async function installSkill(
  root: string,
  slug: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ name: string, path: string, version: string }> {
  const version = await latestSkillVersion(slug)
  const url = `${SKILL_MARKET_URL}/${encodeURIComponent(slug)}/file?path=SKILL.md${version === undefined ? '' : `&version=${encodeURIComponent(version)}`}`
  const timer = new AbortController()
  const deadline = setTimeout(() => timer.abort(), REQUEST_TIMEOUT_MS)
  let response: Response
  let text: string
  try {
    try {
      response = await fetch(url, { headers: { 'user-agent': 'dsh-coder' }, signal: timer.signal })
    } catch (error) {
      throw new CoderFileError('bad-request', `无法下载技能：${error instanceof Error ? error.message : String(error)}`)
    }
    if (!response.ok) throw new CoderFileError('bad-request', `下载技能返回 HTTP ${response.status}`)
    text = await response.text()
  } finally {
    clearTimeout(deadline)
  }
  if (Buffer.byteLength(text, 'utf8') > 256 * 1024) throw new CoderFileError('too-large', 'SKILL.md 超过 256 KB')
  if (text.trim() === '') throw new CoderFileError('bad-request', '技能内容为空')
  return writeSkill(root, slug, text, undefined, config)
}
