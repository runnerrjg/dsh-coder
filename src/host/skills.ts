/**
 * Coder-private skills.
 *
 * Skills shown in the Coder Settings dialog live under
 * `<workspace>/.dsh-coder/skills/<slug>/SKILL.md`. That folder belongs to the
 * code mode alone: it is not the project's `.dsh/skills`, not `.agents/skills`
 * and not the user-level catalog the Agent mode reads, so editing one here
 * never teaches the plain conversation a new skill.
 */
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { CoderFileError, DEFAULT_FILES_CONFIG, readFile, removePath, writeFile, type CoderFilesConfig } from './files.ts'

/** Root of the coder skill catalog, relative to the Session workspace. */
export const SKILLS_DIR = '.dsh-coder/skills'

/** File every skill folder must carry. */
export const SKILL_FILE = 'SKILL.md'

/** Largest SKILL.md a save may produce. */
const MAX_SKILL_BYTES = 256 * 1024

/** One skill row plus its body preview. */
export interface SkillView {
  /** Folder slug, also the key of `settings.skills.enabled`. */
  readonly name: string
  /** Title from the frontmatter, falling back to the folder name. */
  readonly title: string
  readonly description: string
  readonly whenToUse?: string
  /** Workspace-relative path of SKILL.md. */
  readonly path: string
  readonly enabled: boolean
  readonly bytes: number
}

/** A parsed SKILL.md. */
export interface SkillDocument {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly whenToUse?: string
  readonly path: string
  readonly text: string
  readonly version: string
}

/** Frontmatter fields this build understands. */
interface FrontMatter {
  readonly name?: string
  readonly description?: string
  readonly whenToUse?: string
}

/** Strip matching quotes from one frontmatter value. */
function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith('\'') && trimmed.endsWith('\'')))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/**
 * Parse a leading `---` frontmatter block.
 * @param text - full SKILL.md content.
 * @returns the recognized fields and the body that follows the block.
 */
export function parseFrontMatter(text: string): { fields: FrontMatter, body: string } {
  const normalized = text.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { fields: {}, body: normalized }
  const end = normalized.indexOf('\n---', 4)
  if (end < 0) return { fields: {}, body: normalized }
  const block = normalized.slice(4, end)
  const body = normalized.slice(end + 4).replace(/^\n/, '')
  const fields: Record<string, string> = {}
  for (const line of block.split('\n')) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(line)
    if (match === null) continue
    const key = match[1]
    const value = match[2] ?? ''
    if (key !== undefined) fields[key] = unquote(value)
  }
  return {
    fields: {
      ...fields.name === undefined ? {} : { name: fields.name },
      ...fields.description === undefined ? {} : { description: fields.description },
      ...fields.whenToUse === undefined ? {} : { whenToUse: fields.whenToUse },
    },
    body,
  }
}

/** First meaningful paragraph, used when the frontmatter has no description. */
function firstParagraph(body: string): string {
  for (const block of body.split(/\n\s*\n/)) {
    const line = block.split('\n').map(part => part.trim()).find(part => part !== '' && !part.startsWith('#'))
    if (line !== undefined) return line.slice(0, 200)
  }
  return ''
}

/** Slug accepted as a skill folder name. */
export function skillSlug(name: string): string {
  const trimmed = name.trim()
  if (trimmed === '' || trimmed.length > 64) throw new CoderFileError('bad-request', '技能名称长度必须在 1–64 之间')
  if (!/^[A-Za-z0-9\u4e00-\u9fa5][A-Za-z0-9\u4e00-\u9fa5._-]*$/.test(trimmed)) {
    throw new CoderFileError('bad-request', '技能名称只能包含字母、数字、中文、点、下划线和短横线')
  }
  return trimmed
}

/** Absolute folder of one skill. */
function skillFolder(root: string, name: string): string {
  return join(root, SKILLS_DIR, skillSlug(name))
}

/**
 * List every coder skill, enabled state folded in from the settings document.
 * @param root - Session workspace root.
 * @param enabled - `settings.skills.enabled` map.
 * @param config - file limits.
 * @returns one row per skill folder, sorted by title.
 */
export async function listSkills(
  root: string,
  enabled: Readonly<Record<string, boolean>>,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<SkillView[]> {
  const dir = join(root, SKILLS_DIR)
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const rows: SkillView[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const name = entry.name
    const file = join(dir, name, SKILL_FILE)
    const stat = await fs.lstat(file).catch(() => undefined)
    if (stat === undefined || !stat.isFile()) continue
    if (stat.size > Math.min(MAX_SKILL_BYTES, config.maxFileBytes)) continue
    const text = await fs.readFile(file, 'utf8').catch(() => '')
    const { fields, body } = parseFrontMatter(text)
    rows.push({
      name,
      title: fields.name ?? name,
      description: fields.description ?? firstParagraph(body),
      ...fields.whenToUse === undefined ? {} : { whenToUse: fields.whenToUse },
      path: `${SKILLS_DIR}/${name}/${SKILL_FILE}`,
      enabled: enabled[name] !== false,
      bytes: stat.size,
    })
  }
  rows.sort((left, right) => left.title.localeCompare(right.title))
  return rows
}

/** Read one skill's SKILL.md for editing. */
export async function readSkill(
  root: string,
  name: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<SkillDocument> {
  const path = `${SKILLS_DIR}/${skillSlug(name)}/${SKILL_FILE}`
  const file = await readFile(root, path, { ...config, maxFileBytes: MAX_SKILL_BYTES })
  const { fields, body } = parseFrontMatter(file.text)
  return {
    name: skillSlug(name),
    title: fields.name ?? skillSlug(name),
    description: fields.description ?? firstParagraph(body),
    ...fields.whenToUse === undefined ? {} : { whenToUse: fields.whenToUse },
    path,
    text: file.text,
    version: file.version,
  }
}

/**
 * Create or save one skill's SKILL.md.
 * @param root - Session workspace root.
 * @param name - folder slug.
 * @param text - whole document, frontmatter included.
 * @param expectedVersion - version the dialog loaded, undefined for a new skill.
 * @param config - file limits.
 * @returns the skill name, path and new version.
 */
export async function writeSkill(
  root: string,
  name: string,
  text: string,
  expectedVersion: string | undefined,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ name: string, path: string, version: string }> {
  const slug = skillSlug(name)
  const path = `${SKILLS_DIR}/${slug}/${SKILL_FILE}`
  if (Buffer.byteLength(text, 'utf8') > MAX_SKILL_BYTES) {
    throw new CoderFileError('too-large', 'SKILL.md 超过 256 KB')
  }
  // A brand-new skill has no folder yet; make sure the path guard sees the
  // workspace root rather than a missing directory.
  const result = await writeFile(root, path, text, expectedVersion, { ...config, maxFileBytes: MAX_SKILL_BYTES })
  return { name: slug, path, version: result.version }
}

/** Delete one skill folder, including its SKILL.md and any resources. */
export async function removeSkill(
  root: string,
  name: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<void> {
  const folder = skillFolder(root, name)
  const stat = await fs.lstat(folder).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `技能 ${name} 不存在`)
  if (!stat.isDirectory()) throw new CoderFileError('bad-request', `技能 ${name} 不是目录`)
  await removePath(root, `${SKILLS_DIR}/${skillSlug(name)}`, config)
}

