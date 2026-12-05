/**
 * Files the agent's file tools mutated, recorded from the Host's filesystem
 * intents.
 *
 * The change list must show what the agent wrote, not what the workspace
 * happens to hold: a project folder can contain hundreds of files nobody
 * touched this session. The Host announces every file-tool mutation through
 * `fs/write-intent`, `fs/edit-intent` and `fs/delete-intent`; the actor of that
 * intent is the tool execution, which names its Session. Recording those
 * intents is the same source the official workspace-changes plugin uses, and it
 * works without Git.
 */
import { promises as fs } from 'node:fs'

/** How one file differs from the state the Session started in. */
export type AgentChangeKind = 'added' | 'modified' | 'deleted'

/** One path the agent touched, as the tracker reports it. */
export interface AgentChangeRecord {
  /** Absolute path of the file. */
  readonly path: string
  readonly kind: AgentChangeKind
  /** Lines before the Session's first mutation; absent when the file did not exist. */
  readonly before?: number
  /** Lines after the latest mutation; absent when the file no longer exists. */
  readonly after?: number
}

/** Files larger than this are not counted, so a write never blocks on a huge file. */
const MAX_COUNT_BYTES = 2 * 1024 * 1024

/** Baselines larger than this are not kept: the review is an editor document. */
const MAX_BASELINE_BYTES = 256 * 1024

/**
 * Text a file held before the Session first touched it.
 *
 * The in-editor review compares the buffer with the write, so a file that was
 * not open when the agent wrote it still needs its pre-write text. Only the
 * first mutation's text is kept, and only when it can be shown as an editor
 * document.
 * @param absolute - absolute path of the file.
 * @returns the text, `''` when the file was absent, undefined when it cannot be reviewed.
 */
export async function readBaselineText(absolute: string): Promise<string | undefined> {
  try {
    const info = await fs.stat(absolute)
    if (!info.isFile() || info.size > MAX_BASELINE_BYTES) return undefined
    const text = await fs.readFile(absolute, 'utf8')
    return text.includes('\0') ? undefined : text
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? '' : undefined
  }
}

/**
 * Lines in one file.
 * @param absolute - absolute path.
 * @returns the line count, or undefined when the file is missing, binary or too large.
 */
export async function countFileLines(absolute: string): Promise<number | undefined> {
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

/** One tracked file's state inside a Session. */
interface TrackedFile {
  readonly kind: AgentChangeKind
  readonly before?: number
  readonly after?: number
  /** Text the file held before the first mutation; absent when it cannot be reviewed. */
  readonly baseline?: string
}

/**
 * Session-scoped record of the paths the agent's file tools touched.
 *
 * A file created during the Session stays "added" even when later edits touch
 * it, matching the way an untracked file is shown; the first line count is kept
 * as the "before" side, so a modified file can show both numbers without
 * reading its baseline twice.
 */
export class AgentChangeTracker {
  private readonly bySession = new Map<string, Map<string, TrackedFile>>()

  /**
   * Fold one mutation into the Session's record.
   * @param sessionId - Session that issued the mutation.
   * @param absolute - absolute path of the file.
   * @param kind - what the mutation did; a write of a missing file counts as added.
   * @param before - line count before the mutation, when the file existed.
   * @param after - line count after the mutation, when the file still exists.
   * @param baseline - pre-write text, kept from the first mutation only.
   */
  record(
    sessionId: string,
    absolute: string,
    kind: AgentChangeKind,
    before?: number,
    after?: number,
    baseline?: string,
  ): void {
    let files = this.bySession.get(sessionId)
    if (files === undefined) {
      files = new Map()
      this.bySession.set(sessionId, files)
    }
    const previous = files.get(absolute)
    // A file the Session created is still a new file after more edits.
    const nextKind = previous?.kind === 'added' && kind === 'modified' ? 'added' : kind
    files.set(absolute, {
      kind: nextKind,
      // The first "before" is the baseline, including its absence; the latest
      // "after" is the state now, and a deletion is what makes it disappear.
      before: previous === undefined ? before : previous.before,
      after,
      // Only the text the Session replaced is worth keeping: later writes have
      // their own preceding state already on disk.
      baseline: previous === undefined ? baseline : previous.baseline,
    })
  }

  /**
   * Whether this Session already recorded a path.
   * @param sessionId - Session identity.
   * @param absolute - absolute path of the file.
   * @returns true once the first mutation was folded in.
   */
  has(sessionId: string, absolute: string): boolean {
    return this.bySession.get(sessionId)?.has(absolute) === true
  }

  /**
   * Pre-write text of one tracked file, for the in-editor review.
   * @param sessionId - Session identity.
   * @param absolute - absolute path of the file.
   * @returns the text, or undefined when it was never kept.
   */
  baseline(sessionId: string, absolute: string): string | undefined {
    return this.bySession.get(sessionId)?.get(absolute)?.baseline
  }

  /**
   * Read one Session's record.
   * @param sessionId - Session identity.
   * @returns every touched path, in insertion order.
   */
  list(sessionId: string): readonly AgentChangeRecord[] {
    const files = this.bySession.get(sessionId)
    if (files === undefined) return []
    return [...files].map(([path, change]) => ({
      path,
      kind: change.kind,
      before: change.before,
      after: change.after,
    }))
  }

  /**
   * Drop one Session's record once it is disposed.
   * @param sessionId - Session identity.
   */
  forget(sessionId: string): void {
    this.bySession.delete(sessionId)
  }
}
