/**
 * Line counts and reversion for the workbench's change list.
 *
 * The list above the composer shows what the agent wrote this session: one row
 * per changed file with the lines it gained and lost. Git already knows the
 * working-tree difference, so a repository answers with `diff --numstat`; a
 * project without Git treats every file as new, which is what a scaffold the
 * agent has just produced looks like. Reverting restores tracked files from the
 * last commit and removes files the baseline never had.
 */
import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { isAbsolute, join, normalize, relative, sep } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** One file's line delta. */
export interface CoderDiffStat {
  readonly added: number
  readonly deleted: number
  /** Git reports a binary file instead of counts. */
  readonly binary?: true
}

/** Cap on what one Git command may print. */
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024

/** Files larger than this are counted as unknown rather than read into memory. */
const MAX_COUNT_BYTES = 2 * 1024 * 1024

/** Default deadline for one Git call. */
const DEFAULT_TIMEOUT_MS = 4000

/** Whether `candidate` stays inside `root` (both already absolute and normalized). */
function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}

/** Resolve one workspace-relative path, or undefined when it escapes the root. */
function resolveInside(root: string, path: string): string | undefined {
  const candidate = normalize(isAbsolute(path) ? path : join(root, path))
  return isInside(root, candidate) ? candidate : undefined
}

/**
 * Run one Git command inside the workspace.
 * @param root - absolute workspace root.
 * @param args - fixed arguments; no user input reaches the command line.
 * @param timeoutMs - deadline for the child process.
 * @returns stdout, or undefined when Git failed or is not installed.
 */
async function git(root: string, args: readonly string[], timeoutMs: number): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', [...args], {
      cwd: root,
      timeout: timeoutMs,
      maxBuffer: MAX_OUTPUT_BYTES,
      windowsHide: true,
    })
    return stdout
  } catch {
    return undefined
  }
}

/** Lines in one file, or undefined when it is missing, binary or too large. */
async function countLines(absolute: string): Promise<number | undefined> {
  try {
    const info = await fs.stat(absolute)
    if (!info.isFile() || info.size > MAX_COUNT_BYTES) return undefined
    const text = await fs.readFile(absolute, 'utf8')
    if (text.includes('\0')) return undefined
    if (text === '') return 0
    return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
  } catch {
    return undefined
  }
}

/** Strip the repository-relative prefix so paths match the explorer's keys. */
function workspacePath(path: string, prefix: string): string | undefined {
  if (prefix === '') return path
  return path.startsWith(prefix) ? path.slice(prefix.length) : undefined
}

/**
 * Line deltas of the requested files against their baseline.
 * @param root - absolute workspace root.
 * @param paths - workspace-relative paths; empty means every changed file.
 * @param timeoutMs - deadline for each Git call.
 * @returns one entry per path that has a delta.
 */
export async function diffStats(
  root: string,
  paths: readonly string[],
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Record<string, CoderDiffStat>> {
  const wanted = new Set(paths)
  const stats: Record<string, CoderDiffStat> = {}
  const keep = (path: string): boolean => wanted.size === 0 || wanted.has(path)

  const inside = (await git(root, ['rev-parse', '--is-inside-work-tree'], timeoutMs))?.trim()
  if (inside === 'true') {
    const prefix = (await git(root, ['rev-parse', '--show-prefix'], timeoutMs))?.trim() ?? ''
    // A repository with no commit yet has no `HEAD` to diff against; every
    // file it holds is then untracked and is counted below.
    if (await git(root, ['rev-parse', '--verify', 'HEAD'], timeoutMs) !== undefined) {
      const numstat = await git(root, ['diff', '--numstat', '--no-renames', 'HEAD', '--', '.'], timeoutMs)
      for (const line of (numstat ?? '').split('\n')) {
        const [added, deleted, raw] = line.split('\t')
        if (raw === undefined || raw === '') continue
        const path = workspacePath(raw, prefix)
        if (path === undefined || !keep(path)) continue
        stats[path] = added === '-' || deleted === '-'
          ? { added: 0, deleted: 0, binary: true }
          : { added: Number(added) || 0, deleted: Number(deleted) || 0 }
      }
    }
    const others = await git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'], timeoutMs)
    for (const raw of (others ?? '').split('\0')) {
      if (raw === '') continue
      const path = workspacePath(raw, prefix)
      if (path === undefined || !keep(path) || stats[path] !== undefined) continue
      const absolute = resolveInside(root, path)
      if (absolute === undefined) continue
      const count = await countLines(absolute)
      if (count !== undefined) stats[path] = { added: count, deleted: 0 }
    }
    return stats
  }

  // No repository: the whole file is new to the workspace.
  for (const path of paths) {
    const absolute = resolveInside(root, path)
    if (absolute === undefined) continue
    const count = await countLines(absolute)
    if (count !== undefined) stats[path] = { added: count, deleted: 0 }
  }
  return stats
}

/**
 * Restore the requested files to their baseline.
 *
 * Tracked files come back from the last commit; files the baseline never had
 * are removed. Paths outside the workspace are ignored, so a stale list can
 * never touch another project.
 * @param root - absolute workspace root.
 * @param paths - workspace-relative paths to restore.
 * @param timeoutMs - deadline for each Git call.
 * @returns the paths that were restored.
 */
export async function revertPaths(
  root: string,
  paths: readonly string[],
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<readonly string[]> {
  const inside = (await git(root, ['rev-parse', '--is-inside-work-tree'], timeoutMs))?.trim()
  // Without a repository there is no baseline to restore: the only "undo" left
  // would be deleting the files, which must never happen from a stale list.
  if (inside !== 'true') return []
  const prefix = (await git(root, ['rev-parse', '--show-prefix'], timeoutMs))?.trim() ?? ''
  const untracked = new Set<string>()
  const others = await git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'], timeoutMs)
  for (const raw of (others ?? '').split('\0')) {
    if (raw === '') continue
    const path = workspacePath(raw, prefix)
    if (path !== undefined) untracked.add(path)
  }
  const reverted: string[] = []
  for (const path of paths) {
    const absolute = resolveInside(root, path)
    if (absolute === undefined) continue
    if (untracked.has(path)) {
      // A file the baseline never had: removing it is the way back.
      await fs.rm(absolute, { recursive: true, force: true }).catch(() => undefined)
      reverted.push(path)
      continue
    }
    const restored = await git(root, ['checkout', '--', path], timeoutMs)
    if (restored !== undefined) reverted.push(path)
  }
  return reverted
}
