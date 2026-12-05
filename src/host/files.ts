/**
 * Session-scoped file operations for the code workbench.
 *
 * The dsh `workspaceFiles` Remote is deliberately read-only, so the editor's
 * save path needs its own host capability. Every operation resolves the
 * Session's workspace root first, then refuses anything that escapes it.
 */
import { createHash, randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'

/** Structured failure codes the client branches on. */
export type CoderFileErrorCode =
  | 'bad-request'
  | 'not-found'
  | 'outside-workspace'
  | 'not-regular-file'
  | 'not-directory'
  | 'not-text'
  | 'not-media'
  | 'too-large'
  | 'version-conflict'
  | 'read-only'

/** One coded failure with a message the UI can show as a fallback. */
export class CoderFileError extends Error {
  override readonly name = 'CoderFileError'

  /** Stable branch key the client switches on. */
  readonly code: CoderFileErrorCode

  /**
   * @param code - stable branch key.
   * @param message - human-readable detail.
   */
  constructor(code: CoderFileErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

/** Limits and switches the plugin configuration may change. */
export interface CoderFilesConfig {
  /** Largest file the editor may read or write, in bytes. */
  readonly maxFileBytes: number
  /** Allow absolute paths outside the Session workspace root. */
  readonly allowOutsideWorkspace: boolean
}

/** Defaults chosen to keep one request cheap and predictable. */
export const DEFAULT_FILES_CONFIG: CoderFilesConfig = {
  maxFileBytes: 8 * 1024 * 1024,
  allowOutsideWorkspace: false,
}

/** One directory entry as the explorer renders it. */
export interface CoderEntry {
  readonly name: string
  readonly kind: 'file' | 'directory'
  readonly bytes?: number
}

/** Content plus the version token used for optimistic concurrency. */
export interface CoderReadResult {
  readonly path: string
  readonly absolutePath: string
  readonly text: string
  readonly version: string
  readonly bytes: number
}

/** One image the workbench can paint instead of opening as text. */
export interface CoderMediaResult {
  readonly path: string
  readonly absolutePath: string
  readonly mime: string
  /** File bytes, base64-encoded so the browser can build a `data:` URL. */
  readonly base64: string
  readonly bytes: number
  readonly version: string
}

/** Identity of one file without its content. */
export interface CoderStatResult {
  readonly path: string
  readonly absolutePath: string
  readonly version: string
  readonly bytes: number
}

/** Hash of the file bytes; two equal hashes mean the same content. */
function versionOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 32)
}

/** Whether `candidate` stays inside `root` (both already absolute and normalized). */
function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}

/** Reject Git metadata churn from the explorer and the editor. */
function assertNotGitPath(root: string, absolute: string): void {
  const parts = relative(root, absolute).split(sep)
  if (parts.includes('.git')) {
    throw new CoderFileError('bad-request', 'Git metadata is not editable from the code workbench')
  }
}

/** Read a request path as an absolute path inside the workspace root. */
function resolveTarget(root: string, path: string, config: CoderFilesConfig): string {
  if (typeof path !== 'string' || path.trim() === '') {
    throw new CoderFileError('bad-request', 'A path is required')
  }
  const candidate = normalize(isAbsolute(path) ? path : join(root, path))
  if (!config.allowOutsideWorkspace && !isInside(root, candidate)) {
    throw new CoderFileError('outside-workspace', `${path} is outside the Session workspace`)
  }
  if (!config.allowOutsideWorkspace) assertNotGitPath(root, candidate)
  return candidate
}

/** Resolve symbolic links before the containment check so a link cannot escape. */
async function assertRealPathInside(root: string, absolute: string): Promise<void> {
  const realRoot = await fs.realpath(root)
  let probe = absolute
  let suffix = ''
  for (;;) {
    try {
      const real = await fs.realpath(probe)
      const combined = suffix === '' ? real : join(real, suffix)
      if (!isInside(realRoot, combined)) {
        throw new CoderFileError('outside-workspace', `${absolute} resolves outside the Session workspace`)
      }
      return
    } catch (error) {
      if (error instanceof CoderFileError) throw error
      const parent = dirname(probe)
      if (parent === probe) throw new CoderFileError('not-found', `${absolute} does not exist`)
      suffix = suffix === '' ? probe.slice(parent.length + 1) : join(probe.slice(parent.length + 1), suffix)
      probe = parent
    }
  }
}

/** Read one text file through the containment and size guards. */
export async function readFile(
  root: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<CoderReadResult> {
  const absolute = resolveTarget(root, path, config)
  await assertRealPathInside(root, absolute)
  const stat = await fs.lstat(absolute).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `${path} does not exist`)
  if (!stat.isFile()) throw new CoderFileError('not-regular-file', `${path} is not a regular file`)
  if (stat.size > config.maxFileBytes) {
    throw new CoderFileError('too-large', `${path} is larger than ${config.maxFileBytes} bytes`)
  }
  const bytes = await fs.readFile(absolute)
  if (bytes.includes(0)) throw new CoderFileError('not-text', `${path} is not a UTF-8 text file`)
  return {
    path: relative(root, absolute) || '.',
    absolutePath: absolute,
    text: bytes.toString('utf8'),
    version: versionOf(bytes),
    bytes: bytes.length,
  }
}

/**
 * MIME types the workbench renders as a picture.
 *
 * The browser half keeps the same extension list to decide a tab is an image
 * without a round trip, but this table is the authority: a path outside it is
 * refused instead of being streamed to an `<img>`.
 */
const MEDIA_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
}

/**
 * MIME type of one path when it is a renderable image.
 * @param path - workspace-relative or absolute path.
 * @returns the MIME type, or undefined for anything else.
 */
export function mediaTypeOf(path: string): string | undefined {
  const name = path.toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot < 0 ? undefined : MEDIA_TYPES[name.slice(dot + 1)]
}

/** Read one image through the containment and size guards, base64-encoded. */
export async function readMedia(
  root: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<CoderMediaResult> {
  const mime = mediaTypeOf(path)
  if (mime === undefined) {
    throw new CoderFileError('not-media', `${path} is not an image the preview can render`)
  }
  const absolute = resolveTarget(root, path, config)
  await assertRealPathInside(root, absolute)
  const stat = await fs.lstat(absolute).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `${path} does not exist`)
  if (!stat.isFile()) throw new CoderFileError('not-regular-file', `${path} is not a regular file`)
  if (stat.size > config.maxFileBytes) {
    throw new CoderFileError('too-large', `${path} is larger than ${config.maxFileBytes} bytes`)
  }
  const bytes = await fs.readFile(absolute)
  return {
    path: relative(root, absolute) || '.',
    absolutePath: absolute,
    mime,
    base64: bytes.toString('base64'),
    bytes: bytes.length,
    version: versionOf(bytes),
  }
}

/** Read one file's identity and version. */
export async function statFile(
  root: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<CoderStatResult> {
  const absolute = resolveTarget(root, path, config)
  await assertRealPathInside(root, absolute)
  const stat = await fs.lstat(absolute).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `${path} does not exist`)
  if (!stat.isFile()) throw new CoderFileError('not-regular-file', `${path} is not a regular file`)
  const bytes = await fs.readFile(absolute)
  return {
    path: relative(root, absolute) || '.',
    absolutePath: absolute,
    version: versionOf(bytes),
    bytes: bytes.length,
  }
}

/**
 * Write one text file atomically, refusing to overwrite a newer version.
 * @param root - Session workspace root.
 * @param path - target path, absolute or relative to the root.
 * @param text - complete new content.
 * @param expectedVersion - version the editor loaded, or undefined to create a file.
 * @param config - size and containment limits.
 * @returns the new version and byte length.
 */
export async function writeFile(
  root: string,
  path: string,
  text: string,
  expectedVersion: string | undefined,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ version: string, bytes: number }> {
  const absolute = resolveTarget(root, path, config)
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length > config.maxFileBytes) {
    throw new CoderFileError('too-large', `${path} is larger than ${config.maxFileBytes} bytes`)
  }
  const existing = await fs.lstat(absolute).catch(() => undefined)
  if (existing !== undefined) {
    if (!existing.isFile()) throw new CoderFileError('not-regular-file', `${path} is not a regular file`)
    if (expectedVersion === undefined) {
      throw new CoderFileError('version-conflict', `${path} already exists`)
    }
    const current = versionOf(await fs.readFile(absolute))
    if (current !== expectedVersion) {
      throw new CoderFileError('version-conflict', `${path} changed on disk since it was opened`)
    }
  } else {
    await assertRealPathInside(root, absolute)
    if (expectedVersion !== undefined) {
      throw new CoderFileError('version-conflict', `${path} was removed on disk`)
    }
  }
  await fs.mkdir(dirname(absolute), { recursive: true })
  const temp = join(dirname(absolute), `.${randomBytes(6).toString('hex')}.dsh-coder.tmp`)
  await fs.writeFile(temp, bytes)
  await fs.rename(temp, absolute)
  return { version: versionOf(bytes), bytes: bytes.length }
}

/** List one directory's direct entries, directories first. */
export async function listDirectory(
  root: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<{ path: string, entries: CoderEntry[] }> {
  const absolute = resolveTarget(root, path, config)
  await assertRealPathInside(root, absolute)
  const stat = await fs.lstat(absolute).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `${path} does not exist`)
  if (!stat.isDirectory()) throw new CoderFileError('not-directory', `${path} is not a directory`)
  const names = await fs.readdir(absolute, { withFileTypes: true })
  const entries: CoderEntry[] = []
  for (const entry of names) {
    if (entry.name === '.git' || entry.name.endsWith('.dsh-coder.tmp')) continue
    if (entry.isDirectory()) {
      entries.push({ name: entry.name, kind: 'directory' })
    } else if (entry.isFile()) {
      const info = await fs.stat(join(absolute, entry.name)).catch(() => undefined)
      entries.push({ name: entry.name, kind: 'file', bytes: info?.size ?? 0 })
    }
  }
  entries.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1)
  return { path: relative(root, absolute) || '.', entries }
}

/** Create one directory inside the workspace. */
export async function makeDirectory(
  root: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<void> {
  const absolute = resolveTarget(root, path, config)
  await assertRealPathInside(root, absolute)
  await fs.mkdir(absolute, { recursive: true })
}

/** Remove one file or empty directory inside the workspace. */
export async function removePath(
  root: string,
  path: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<void> {
  const absolute = resolveTarget(root, path, config)
  await assertRealPathInside(root, absolute)
  const stat = await fs.lstat(absolute).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `${path} does not exist`)
  await fs.rm(absolute, { recursive: stat.isDirectory() })
}

/**
 * Rename (move) one file or directory inside the workspace.
 * Both source and destination are resolved and checked for containment.
 */
export async function renamePath(
  root: string,
  srcPath: string,
  dstPath: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<void> {
  const srcAbsolute = resolveTarget(root, srcPath, config)
  const dstAbsolute = resolveTarget(root, dstPath, config)
  await assertRealPathInside(root, srcAbsolute)
  await assertRealPathInside(root, dstAbsolute)
  const stat = await fs.lstat(srcAbsolute).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `${srcPath} does not exist`)
  await fs.mkdir(dirname(dstAbsolute), { recursive: true })
  await fs.rename(srcAbsolute, dstAbsolute)
}

/**
 * Copy one file or directory recursively inside the workspace.
 * Directories are copied recursively.
 */
export async function copyPath(
  root: string,
  srcPath: string,
  dstPath: string,
  config: CoderFilesConfig = DEFAULT_FILES_CONFIG,
): Promise<void> {
  const srcAbsolute = resolveTarget(root, srcPath, config)
  const dstAbsolute = resolveTarget(root, dstPath, config)
  await assertRealPathInside(root, srcAbsolute)
  await assertRealPathInside(root, dstAbsolute)
  const stat = await fs.lstat(srcAbsolute).catch(() => undefined)
  if (stat === undefined) throw new CoderFileError('not-found', `${srcPath} does not exist`)
  await fs.mkdir(dirname(dstAbsolute), { recursive: true })
  await fs.cp(srcAbsolute, dstAbsolute, { recursive: true })
}

/** Path helpers exposed for tests and diagnostics. */
export const internals = { isInside, resolveTarget, versionOf, resolve }
