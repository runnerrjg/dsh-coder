/**
 * Git working-tree state for the explorer's SCM decorations.
 *
 * VS Code colors a changed file in the explorer: green for a path the
 * repository has not committed yet, yellow for an edited tracked file, red for
 * a deletion. The workbench shows the same decorations, so it needs the same
 * baseline; Git already computes it, and the workspace may not be a repository
 * at all (a freshly created project), which is reported as no baseline.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** How one workspace path differs from the last commit. */
export type VcsChangeKind = 'added' | 'modified' | 'deleted'

/** One status answer: whether Git knows this workspace, and its changes. */
export interface VcsStatus {
  /** False when the workspace is not inside a Git work tree. */
  readonly repository: boolean
  /** Workspace-relative paths, with POSIX separators. */
  readonly changes: Readonly<Record<string, VcsChangeKind>>
}

/** Cap on what one status scan may print, so a huge tree cannot bloat the reply. */
const MAX_STATUS_BYTES = 4 * 1024 * 1024

/** Default deadline; a status scan that runs longer is treated as no baseline. */
const DEFAULT_TIMEOUT_MS = 4000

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
      maxBuffer: MAX_STATUS_BYTES,
      windowsHide: true,
    })
    return stdout
  } catch {
    return undefined
  }
}

/** Map one porcelain status pair to the decoration kind. */
function kindOf(x: string, y: string): VcsChangeKind | undefined {
  if (x === '?' && y === '?') return 'added'
  if (x === 'D' || y === 'D') return 'deleted'
  if (x === 'A') return 'added'
  if (x === 'R' || x === 'C' || y === 'R' || y === 'C') return 'modified'
  if (x === '!' || y === '!') return undefined
  return 'modified'
}

/**
 * Read the working-tree state of one workspace.
 *
 * A workspace outside a Git work tree has no baseline to compare against: the
 * caller treats every file as newly written, which is exactly what a project
 * the agent has just scaffolded looks like before its first commit.
 * @param root - absolute workspace root.
 * @param timeoutMs - deadline for each Git call.
 * @returns the status map; `repository` is false when Git is unusable.
 */
export async function gitStatus(root: string, timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<VcsStatus> {
  const inside = await git(root, ['rev-parse', '--is-inside-work-tree'], timeoutMs)
  // No repository means no baseline to compare against; it does NOT mean every
  // file in the folder was changed. What the agent actually wrote is recorded
  // separately, from the file-tool intents it announced.
  if (inside?.trim() !== 'true') return { repository: false, changes: {} }

  // A workspace may be a subdirectory of the repository: status paths are
  // relative to the repository root, so the prefix is stripped to keep them
  // keyed the way the explorer keys its rows.
  const prefix = (await git(root, ['rev-parse', '--show-prefix'], timeoutMs))?.trim() ?? ''
  const porcelain = await git(
    root,
    ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'],
    timeoutMs,
  )
  // A status that could not be read (a timeout on a huge tree) must not read
  // as a clean tree: without `files` the client keeps the last decorations.
  if (porcelain === undefined) return { repository: false, changes: {} }

  const changes: Record<string, VcsChangeKind> = {}
  const tokens = porcelain.split('\0')
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    // `XY <path>`: two status letters, one space, then the path.
    if (token === undefined || token.length < 4) continue
    const x = token.charAt(0)
    const y = token.charAt(1)
    let path = token.slice(3)
    // A rename or copy entry is followed by the former path as its own token.
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') index += 1
    if (prefix !== '' && path.startsWith(prefix)) path = path.slice(prefix.length)
    else if (prefix !== '') continue
    const kind = kindOf(x, y)
    if (kind !== undefined && path !== '') changes[path] = kind
  }
  return { repository: true, changes }
}
