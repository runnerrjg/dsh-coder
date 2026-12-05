/**
 * Rules the Coder Settings dialog shows.
 *
 * Two families are merged into one list: the instruction chain dsh itself reads
 * (`AGENTS.md` / `CLAUDE.md` plus their `.local` overrides, user-global first),
 * and markdown rules under `<workspace>/.dsh/rules` and
 * `<workspace>/.dsh-coder/rules`.
 *
 * Only the two `rules` directories are writable. The instruction chain stays
 * read-only on purpose: editing it from the code workbench would silently
 * change the plain Agent mode's behaviour.
 */
import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { CoderFileError, DEFAULT_FILES_CONFIG, internals, listDirectory, readFile, removePath, statFile, writeFile, type CoderFilesConfig } from './files.ts'

/** Where one rule comes from, which is also how the UI groups it. */
export type RuleScope = 'user-global' | 'agents-global' | 'project' | 'local' | 'dsh-rules' | 'coder-rules'

/** One rule row plus its preview text. */
export interface RuleView {
  /** Stable key: workspace-relative path, or the absolute path when outside. */
  readonly id: string
  readonly label: string
  readonly scope: RuleScope
  /** Workspace-relative path, or absolute for a user-global instruction file. */
  readonly path: string
  readonly absolutePath: string
  /** Preview text; null when the file could not be read. */
  readonly text: string | null
  /** Whether the dialog may save it. */
  readonly writable: boolean
  readonly bytes: number
  /** The preview stopped at the size cap. */
  readonly truncated: boolean
  /** Content hash for a writable rule; null for read-only entries. */
  readonly version: string | null
  /** Read failure shown in place of the text. */
  readonly error?: string
}

/** Project-root marker names, matching dsh's instruction discovery. */
const PROJECT_ROOT_MARKERS = ['.git'] as const

/** Instruction file names, in the order dsh reads them. */
const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md'] as const

/** Local override names, read after the plain candidates of the same folder. */
const LOCAL_INSTRUCTION_FILES = ['AGENTS.local.md', 'CLAUDE.local.md'] as const

/** Directories whose markdown files the dialog may write. */
const RULE_DIRS = ['.dsh/rules', '.dsh-coder/rules'] as const

/** Preview cap; larger files are shown truncated instead of failing the list. */
const PREVIEW_BYTES = 256 * 1024

/** Largest rule a save may produce. */
const MAX_RULE_BYTES = 512 * 1024

/** Expand `~` and resolve the dsh home directory from the environment. */
export function resolveDshHome(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.DSH_HOME?.trim()
  if (explicit !== undefined && explicit !== '') return explicit.startsWith('~') ? join(homedir(), explicit.slice(1)) : explicit
  return join(homedir(), '.dsh')
}

/** Expand `~` and resolve the agents home directory from the environment. */
export function resolveAgentsHome(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.DSH_AGENTS_HOME?.trim()
  if (explicit !== undefined && explicit !== '') return explicit.startsWith('~') ? join(homedir(), explicit.slice(1)) : explicit
  return join(homedir(), '.agents')
}

/** Whether a directory exists and is a directory. */
async function isDirectory(path: string): Promise<boolean> {
  const stat = await fs.stat(path).catch(() => undefined)
  return stat?.isDirectory() === true
}

/** Whether a path exists at all (file, directory or link). */
async function exists(path: string): Promise<boolean> {
  return (await fs.lstat(path).catch(() => undefined)) !== undefined
}

/**
 * Nearest ancestor carrying a project-root marker.
 * @param cwd - workspace root to start from.
 * @returns the marker directory, or the starting folder when none is found.
 */
export async function findProjectRoot(cwd: string): Promise<string> {
  let current = cwd
  for (;;) {
    for (const marker of PROJECT_ROOT_MARKERS) {
      if (await exists(join(current, marker))) return current
    }
    const parent = dirname(current)
    if (parent === current) return cwd
    current = parent
  }
}

/** Directories from the project root down to the workspace, widest first. */
function ancestorChain(root: string, cwd: string): string[] {
  const chain: string[] = []
  let current = cwd
  for (;;) {
    chain.unshift(current)
    if (current === root) break
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return chain
}

/** Workspace-relative form when the path stays inside, else the absolute path. */
function displayPath(workspaceRoot: string, absolute: string): string {
  const rel = relative(workspaceRoot, absolute)
  if (rel === '' || rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) return absolute
  return rel.split(sep).join('/')
}

/** Read one file's preview, capping the bytes the dialog has to render. */
async function previewOf(absolute: string, config: CoderFilesConfig): Promise<{ text: string | null, bytes: number, truncated: boolean, error?: string }> {
  const stat = await fs.lstat(absolute).catch(() => undefined)
  if (stat === undefined || !stat.isFile()) return { text: null, bytes: 0, truncated: false, error: '文件不存在' }
  const cap = Math.min(PREVIEW_BYTES, config.maxFileBytes)
  const bytes = Math.min(stat.size, cap)
  try {
    const handle = await fs.open(absolute, 'r')
    try {
      const buffer = Buffer.alloc(bytes)
      await handle.read(buffer, 0, bytes, 0)
      return { text: buffer.toString('utf8'), bytes: stat.size, truncated: stat.size > cap }
    } finally {
      await handle.close()
    }
  } catch (error) {
    return { text: null, bytes: stat.size, truncated: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Build one row for an instruction file, read-only by construction. */
async function instructionRow(
  workspaceRoot: string,
  absolute: string,
  scope: RuleScope,
  label: string,
  config: CoderFilesConfig,
): Promise<RuleView> {
  const preview = await previewOf(absolute, config)
  return {
    id: absolute,
    label,
    scope,
    path: displayPath(workspaceRoot, absolute),
    absolutePath: absolute,
    text: preview.text,
    writable: false,
    bytes: preview.bytes,
    truncated: preview.truncated,
    version: null,
    ...preview.error === undefined ? {} : { error: preview.error },
  }
}

/** Every markdown file of one rules directory, sorted by name. */
async function directoryRules(
  workspaceRoot: string,
  dir: string,
  scope: RuleScope,
  config: CoderFilesConfig,
): Promise<RuleView[]> {
  const absoluteDir = join(workspaceRoot, dir)
  if (!await isDirectory(absoluteDir)) return []
  let entries
  try {
    entries = await listDirectory(workspaceRoot, dir, config)
  } catch (_missing) {
    return []
  }
  const rows: RuleView[] = []
  for (const entry of entries.entries) {
    if (entry.kind !== 'file' || extname(entry.name).toLowerCase() !== '.md') continue
    const absolute = join(absoluteDir, entry.name)
    const path = `${dir}/${entry.name}`
    // Writable rules are read in full: the editor needs the version its save
    // is checked against, and the 512 KB cap already bounds the payload.
    let text: string | null = null
    let version: string | null = null
    let bytes = entry.bytes ?? 0
    let error: string | undefined
    try {
      const read = await readFile(workspaceRoot, path, { ...config, maxFileBytes: MAX_RULE_BYTES })
      text = read.text
      version = read.version
      bytes = read.bytes
    } catch (readError: unknown) {
      error = readError instanceof Error ? readError.message : String(readError)
    }
    rows.push({
      id: displayPath(workspaceRoot, absolute),
      label: entry.name,
      scope,
      path,
      absolutePath: absolute,
      text,
      writable: true,
      bytes,
      truncated: false,
      version,
      ...error === undefined ? {} : { error },
    })
  }
  return rows
}

/**
 * Discover every rule, user-global first and the two writable folders last.
 * @param workspaceRoot - Session workspace root.
 * @param config - file limits.
 * @returns the merged rows, in reading order.
 */
export async function listRules(
  workspaceRoot: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<RuleView[]> {
  const rows: RuleView[] = []
  const seen = new Set<string>()

  const push = (row: RuleView): void => {
    if (seen.has(row.absolutePath)) return
    seen.add(row.absolutePath)
    rows.push(row)
  }

  // User level first, the same order dsh applies (dshHome then agentsHome).
  for (const [home, scope] of [
    [resolveDshHome(), 'user-global'],
    [resolveAgentsHome(), 'agents-global'],
  ] as const) {
    for (const name of INSTRUCTION_FILES) {
      const absolute = join(home, name)
      if (await exists(absolute)) push(await instructionRow(workspaceRoot, absolute, scope, name, config))
    }
  }

  // Project level: root → workspace, plain candidates before local overrides.
  const projectRoot = await findProjectRoot(workspaceRoot)
  for (const dir of ancestorChain(projectRoot, workspaceRoot)) {
    for (const name of INSTRUCTION_FILES) {
      const absolute = join(dir, name)
      if (!await exists(absolute)) continue
      const scope: RuleScope = 'project'
      const label = dir === workspaceRoot ? name : `${displayPath(workspaceRoot, join(dir, name))}`
      push(await instructionRow(workspaceRoot, absolute, scope, label, config))
    }
    for (const name of LOCAL_INSTRUCTION_FILES) {
      const absolute = join(dir, name)
      if (!await exists(absolute)) continue
      push(await instructionRow(workspaceRoot, absolute, 'local', dir === workspaceRoot ? name : displayPath(workspaceRoot, join(dir, name)), config))
    }
  }

  for (const row of await directoryRules(workspaceRoot, '.dsh/rules', 'dsh-rules', config)) push(row)
  for (const row of await directoryRules(workspaceRoot, '.dsh-coder/rules', 'coder-rules', config)) push(row)
  return rows
}

/** Normalize a path the client sent, refusing anything that is not a rule file. */
function ruleTarget(workspaceRoot: string, path: string): { absolute: string, relativePath: string } {
  const absolute = internals.resolveTarget(workspaceRoot, path, DEFAULT_FILES_CONFIG)
  const relativePath = relative(workspaceRoot, absolute).split(sep).join('/')
  const inside = RULE_DIRS.some(dir => relativePath.startsWith(`${dir}/`))
  if (!inside) {
    throw new CoderFileError('read-only', `${relativePath} 属于 Agent 指令链，只能在编辑器中查看`)
  }
  if (extname(relativePath).toLowerCase() !== '.md') {
    throw new CoderFileError('bad-request', '规则文件必须是 .md')
  }
  if (relativePath.split('/').includes('..')) {
    throw new CoderFileError('outside-workspace', `${path} 不在规则目录内`)
  }
  return { absolute, relativePath }
}

/** Read one writable rule for editing. */
export async function readRule(
  workspaceRoot: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ path: string, text: string, version: string, bytes: number }> {
  const target = ruleTarget(workspaceRoot, path)
  const file = await readFile(workspaceRoot, target.relativePath, { ...config, maxFileBytes: MAX_RULE_BYTES })
  return { path: target.relativePath, text: file.text, version: file.version, bytes: file.bytes }
}

/** Save one rule, checked against the version the dialog loaded. */
export async function writeRule(
  workspaceRoot: string,
  path: string,
  text: string,
  expectedVersion: string | undefined,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ path: string, version: string }> {
  const target = ruleTarget(workspaceRoot, path)
  if (Buffer.byteLength(text, 'utf8') > MAX_RULE_BYTES) {
    throw new CoderFileError('too-large', '规则文件超过 512 KB')
  }
  const result = await writeFile(workspaceRoot, target.relativePath, text, expectedVersion, { ...config, maxFileBytes: MAX_RULE_BYTES })
  return { path: target.relativePath, version: result.version }
}

/** Slug of a new rule's file name: lowercase words joined by dashes. */
function ruleFileName(name: string): string {
  const trimmed = name.trim()
  if (trimmed === '' || trimmed.length > 80) throw new CoderFileError('bad-request', '规则名称长度必须在 1–80 之间')
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5._-]+/g, '-').replace(/^-+|-+$/g, '')
  if (slug === '') throw new CoderFileError('bad-request', '规则名称至少要包含一个字母或数字')
  return slug.endsWith('.md') ? slug : `${slug}.md`
}

/** Create one coder-owned rule and return its path. */
export async function createRule(
  workspaceRoot: string,
  name: string,
  text: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ path: string, version: string }> {
  const file = ruleFileName(name)
  const path = `.dsh-coder/rules/${file}`
  const stat = await statFile(workspaceRoot, path, config).catch(() => undefined)
  if (stat !== undefined) throw new CoderFileError('version-conflict', `${path} 已存在`)
  const result = await writeFile(workspaceRoot, path, text, undefined, config)
  return { path, version: result.version }
}

/** Delete one writable rule. */
export async function removeRule(
  workspaceRoot: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<void> {
  const target = ruleTarget(workspaceRoot, path)
  await removePath(workspaceRoot, target.relativePath, config)
}
