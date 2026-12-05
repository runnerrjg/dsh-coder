/**
 * Browser-side access to the coder-only settings document and its folders.
 *
 * Everything here talks to the plugin's own `/dsh-coder/api` route. Nothing
 * goes through the Host's settings namespace or MCP manager: those are
 * process-wide, and the dialog promises to leave the plain Agent mode alone.
 */
import { callHost, type CoderRuntime } from '../services.ts'

/** Transports the form and the probe understand. */
export type McpTransport = 'stdio' | 'http' | 'sse'

/** One coder-private MCP server. */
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

/** The settings document stored in `.dsh-coder/settings.json`. */
export interface CoderSettings {
  readonly version: 1
  readonly mcp: Readonly<Record<string, McpServerConfig>>
  readonly skills: { readonly enabled: Readonly<Record<string, boolean>> }
}

/** Document plus the version a write must still match. */
export interface CoderSettingsRead {
  readonly settings: CoderSettings
  readonly version: string | null
  readonly warnings: readonly string[]
  /** Login name of the Host process; absent when an older Host answers. */
  readonly user?: string
}

/** Where one rule comes from. */
export type RuleScope = 'user-global' | 'agents-global' | 'project' | 'local' | 'dsh-rules' | 'coder-rules'

/** One rule row with its preview. */
export interface RuleView {
  readonly id: string
  readonly label: string
  readonly scope: RuleScope
  readonly path: string
  readonly absolutePath: string
  readonly text: string | null
  readonly writable: boolean
  readonly bytes: number
  readonly truncated: boolean
  readonly version: string | null
  readonly error?: string
}

/** One skill row. */
export interface SkillView {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly whenToUse?: string
  readonly path: string
  readonly enabled: boolean
  readonly bytes: number
}

/** One SKILL.md loaded for editing. */
export interface SkillDocument {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly whenToUse?: string
  readonly path: string
  readonly text: string
  readonly version: string
}

/** Outcome of one MCP probe. */
export interface ProbeResult {
  readonly ok: boolean
  readonly stage: 'initialize' | 'tools'
  readonly tools?: readonly string[]
  readonly durationMs: number
  readonly message: string
}

/** Catalog the dialog can browse. */
export type MarketKind = 'mcp' | 'skill'

/** One environment variable a catalog MCP server asks for. */
export interface MarketEnvVar {
  readonly name: string
  readonly description?: string
  readonly required: boolean
  readonly secret: boolean
  readonly default?: string
}

/** One normalized catalog row. */
export interface MarketEntry {
  readonly id: string
  readonly kind: MarketKind
  readonly name: string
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
  /** Catalog categories, used by the market filter chips. */
  readonly categories?: readonly string[]
  /** Installed server key, or `true` once a skill folder exists. */
  readonly installed?: string | true
}

/** One page of the catalog. */
export interface MarketPage {
  readonly kind: MarketKind
  readonly entries: readonly MarketEntry[]
  readonly nextCursor: string | null
}

/** What an install returned. */
export interface MarketInstall {
  readonly kind: MarketKind
  readonly name: string
  readonly path?: string
  readonly version?: string
  readonly entry?: McpServerConfig
}

/** One writable rule read for editing. */
export interface RuleDocument {
  readonly path: string
  readonly text: string
  readonly version: string
  readonly bytes: number
}

/** The settings operations the dialog calls. */
export interface SettingsClient {
  get(sessionId: string, signal?: AbortSignal): Promise<CoderSettingsRead>
  save(
    sessionId: string,
    settings: CoderSettings,
    expectedVersion: string | null,
    signal?: AbortSignal,
  ): Promise<{ settings: CoderSettings, version: string }>
  rules(sessionId: string, signal?: AbortSignal): Promise<readonly RuleView[]>
  getRule(sessionId: string, path: string, signal?: AbortSignal): Promise<RuleDocument>
  writeRule(
    sessionId: string,
    path: string,
    text: string,
    expectedVersion: string | undefined,
    signal?: AbortSignal,
  ): Promise<{ path: string, version: string }>
  createRule(sessionId: string, name: string, text: string, signal?: AbortSignal): Promise<{ path: string, version: string }>
  removeRule(sessionId: string, path: string, signal?: AbortSignal): Promise<void>
  skills(sessionId: string, signal?: AbortSignal): Promise<readonly SkillView[]>
  getSkill(sessionId: string, name: string, signal?: AbortSignal): Promise<SkillDocument>
  saveSkill(
    sessionId: string,
    name: string,
    text: string,
    expectedVersion: string | undefined,
    signal?: AbortSignal,
  ): Promise<{ name: string, path: string, version: string }>
  removeSkill(sessionId: string, name: string, signal?: AbortSignal): Promise<void>
  probe(sessionId: string, name: string, signal?: AbortSignal): Promise<ProbeResult>
  market(
    sessionId: string,
    kind: MarketKind,
    query: string,
    cursor?: string,
    signal?: AbortSignal,
  ): Promise<MarketPage>
  install(
    sessionId: string,
    kind: MarketKind,
    id: string,
    signal?: AbortSignal,
  ): Promise<MarketInstall>
}

/** Build the settings client over the plugin's Host route. */
export function createSettingsClient(): SettingsClient {
  return {
    get(sessionId, signal) {
      return callHost<CoderSettingsRead>({ op: 'coder-get', sessionId }, signal)
    },
    async save(sessionId, settings, expectedVersion, signal) {
      return callHost<{ settings: CoderSettings, version: string }>({
        op: 'coder-save',
        sessionId,
        settings,
        ...expectedVersion === null ? {} : { expectedVersion },
      }, signal)
    },
    async rules(sessionId, signal) {
      const value = await callHost<{ rules: readonly RuleView[] }>({ op: 'rules-list', sessionId }, signal)
      return value.rules
    },
    getRule(sessionId, path, signal) {
      return callHost<RuleDocument>({ op: 'rule-get', sessionId, path }, signal)
    },
    writeRule(sessionId, path, text, expectedVersion, signal) {
      return callHost<{ path: string, version: string }>(
        { op: 'rule-write', sessionId, path, text, ...expectedVersion === undefined ? {} : { expectedVersion } },
        signal,
      )
    },
    createRule(sessionId, name, text, signal) {
      return callHost<{ path: string, version: string }>({ op: 'rule-create', sessionId, name, text }, signal)
    },
    async removeRule(sessionId, path, signal) {
      await callHost({ op: 'rule-remove', sessionId, path }, signal)
    },
    async skills(sessionId, signal) {
      const value = await callHost<{ skills: readonly SkillView[] }>({ op: 'skills-list', sessionId }, signal)
      return value.skills
    },
    getSkill(sessionId, name, signal) {
      return callHost<SkillDocument>({ op: 'skill-get', sessionId, name }, signal)
    },
    saveSkill(sessionId, name, text, expectedVersion, signal) {
      return callHost<{ name: string, path: string, version: string }>(
        { op: 'skill-save', sessionId, name, text, ...expectedVersion === undefined ? {} : { expectedVersion } },
        signal,
      )
    },
    async removeSkill(sessionId, name, signal) {
      await callHost({ op: 'skill-remove', sessionId, name }, signal)
    },
    probe(sessionId, name, signal) {
      return callHost<ProbeResult>({ op: 'mcp-probe', sessionId, name }, signal)
    },
    async market(sessionId, kind, query, cursor, signal) {
      return callHost<MarketPage>({
        op: 'market-list',
        sessionId,
        kind,
        query,
        ...cursor === undefined ? {} : { cursor },
      }, signal)
    },
    install(sessionId, kind, id, signal) {
      return callHost<MarketInstall>({ op: 'market-install', sessionId, kind, id }, signal)
    },
  }
}

/** The slice of the workbench runtime the dialog needs. */
export type SettingsRuntime = Pick<CoderRuntime, 'settings'>
