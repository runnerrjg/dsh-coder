/**
 * The one writer of a workspace's change decorations.
 *
 * The explorer's colors and the change list above the composer read the same
 * store, and a workspace changes while the user reads it: the agent writes
 * files from outside the editor. A short interval pulls the Host's working-tree
 * answer (Git status, or the file listing of a project without Git), plus an
 * immediate pull whenever a folder watch fires, so both surfaces refresh
 * together within a fraction of a second. Paths the user accepted stay hidden.
 */
import { useEffect } from 'react'
import type { CoderRuntime } from '../services.ts'
import { dismissedOf, setChanges, setLineCounts } from '../store.ts'
import type { ChangeLineCounts, FileChangeKind } from '../store.ts'

/** Poll period while the agent is idle, and while it is writing, in milliseconds. */
const IDLE_INTERVAL = 2000
const RUNNING_INTERVAL = 600

/** Mounted syncs by scope, so a folder watch can ask for an immediate pull. */
const refreshers = new Map<string, () => void>()

/**
 * Ask the mounted sync of one scope to run now.
 * @param scope - key from {@link editorScopeOf}.
 */
export function requestChangeSync(scope: string): void {
  refreshers.get(scope)?.()
}

/**
 * Read what the agent wrote and publish it as the scope's decorations.
 *
 * The Host's agent-change record is authoritative: it lists exactly the paths
 * the file tools mutated this Session, with the line counts around each write,
 * and it exists whether or not the workspace is a repository. A project with
 * hundreds of untouched files therefore contributes nothing to the list.
 *
 * An older Host without that operation falls back to Git's working tree, which
 * is the closest thing it can answer — but no response ever turns "this folder
 * has files" into "the agent changed them".
 * @param runtime - workbench services.
 * @param sessionId - Session whose workspace is read.
 * @param scope - key from {@link editorScopeOf}.
 */
export async function syncWorkspaceChanges(
  runtime: CoderRuntime,
  sessionId: string,
  scope: string,
): Promise<void> {
  const agentChanges = runtime.files.agentChanges
  if (agentChanges !== undefined) {
    let files
    try {
      files = await agentChanges(sessionId)
    } catch {
      return
    }
    const dismissed = dismissedOf(scope).getSnapshot()
    const next = new Map<string, FileChangeKind>()
    const counts = new Map<string, ChangeLineCounts>()
    for (const file of files) {
      if (dismissed.has(file.path)) continue
      next.set(file.path, file.kind)
      counts.set(file.path, {
        ...file.before === undefined ? {} : { before: file.before },
        ...file.after === undefined ? {} : { after: file.after },
      })
    }
    setChanges(scope, next)
    setLineCounts(scope, counts)
    return
  }

  const vcs = runtime.files.vcs
  if (vcs === undefined) return
  let status
  try {
    status = await vcs(sessionId)
  } catch {
    return
  }
  // Without a repository there is no baseline, and the workspace's files are
  // not the agent's edits.
  if (!status.repository) return
  const dismissed = dismissedOf(scope).getSnapshot()
  const next = new Map<string, FileChangeKind>()
  for (const [path, kind] of Object.entries(status.changes)) {
    if (!dismissed.has(path)) next.set(path, kind)
  }
  setChanges(scope, next)
  setLineCounts(scope, new Map())
}

/**
 * Keep one scope's decorations live while the workbench is mounted.
 *
 * A running turn is polled tightly, because that is when the agent writes the
 * files the change list is about; an idle Session still polls, so edits made in
 * another window show up. Folder watches short-circuit both by asking for an
 * immediate read.
 * @param runtime - workbench services.
 * @param sessionId - current Session, absent while none is selected.
 * @param scope - key from {@link editorScopeOf}.
 * @param running - whether the Session's turn is active.
 */
export function useChangeSync(
  runtime: CoderRuntime,
  sessionId: string | undefined,
  scope: string,
  running = false,
): void {
  useEffect(() => {
    if (sessionId === undefined) return
    let alive = true
    let busy = false
    const run = (): void => {
      // One read at a time: a slow Git answer must not stack up behind a poll.
      if (busy || !alive) return
      busy = true
      void syncWorkspaceChanges(runtime, sessionId, scope).finally(() => { busy = false })
    }
    refreshers.set(scope, run)
    run()
    const timer = setInterval(run, running ? RUNNING_INTERVAL : IDLE_INTERVAL)
    return () => {
      alive = false
      clearInterval(timer)
      if (refreshers.get(scope) === run) refreshers.delete(scope)
    }
  }, [runtime, sessionId, scope, running])
}
