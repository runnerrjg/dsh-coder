/**
 * File change list above the composer.
 *
 * It follows the review strip of a coding agent: how many files the Session
 * wrote, the checkpoint the user has accepted, one row per file with its line
 * deltas, and the accept / revert / review actions. The rows come from the
 * workspace's decoration store, so the list and the explorer always agree;
 * the line counts come from the Host, which compares each file with the
 * baseline Git (or the first sight of the project) provides.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ChangedFileStat, CoderRuntime } from '../services.ts'
import {
  acceptCheckpoint, baseName, changesOf, checkpointsOf, clearChanges, clearDismissed, dirName,
  dismissChanges, dismissedOf, editorScopeOf, lineCountsOf, transcriptOpenerOf, useStore,
} from '../store.ts'
import type { Source } from '../types.ts'
import { requestChangeSync } from '../panel/changeSync.ts'
import { FileIcon } from '../ui/FileIcon.tsx'
import { Icon } from '../ui/Icon.tsx'

/** One rendered row of the list. */
interface ChangeRow {
  readonly path: string
  readonly name: string
  /** Directory shown after the name, relative to the workspace root. */
  readonly where: string
  readonly kind: 'added' | 'modified' | 'deleted'
}

/** Props of the change list registration. */
export interface ChangeListProps {
  readonly runtime: CoderRuntime
  readonly sessionId?: string | undefined
  /** Layout panel source, used to keep the list inside the code workbench. */
  readonly activePanel?: Source<{ readonly activePanelId: string | null }> | undefined
  /** `main` key of the workbench panel. */
  readonly panelId: string
}

/** Workspace root of one Session, resolved the way the workbench resolves it. */
function useWorkspaceRoot(runtime: CoderRuntime, sessionId: string): string {
  const [fallback, setFallback] = useState('')
  const root = useSyncExternalStore(
    listener => runtime.sessions.list.subscribe(listener),
    () => {
      const summary = runtime.sessions.list.getSnapshot().byId[sessionId]
      return summary?.projectionValues?.workingDirectory ?? summary?.cwd ?? ''
    },
    () => '',
  )
  useEffect(() => {
    if (root !== '') {
      setFallback('')
      return
    }
    let cancelled = false
    void runtime.files.root(sessionId).then((value) => {
      if (!cancelled) setFallback(value)
    }).catch(() => { /* the list simply stays hidden until a root resolves */ })
    return () => { cancelled = true }
  }, [runtime, sessionId, root])
  return root !== '' ? root : fallback
}

/** Whether this row's path still differs from the baseline. */
const ORDER: Record<ChangeRow['kind'], number> = { added: 0, modified: 1, deleted: 2 }

/**
 * Render the change list, or nothing when the workbench is not on screen.
 * @param props - Session, runtime and the panel it belongs to.
 * @returns the strip, or null outside the code workbench.
 */
export function ChangeList(props: ChangeListProps) {
  const { activePanel, panelId } = props
  const visible = useSyncExternalStore(
    listener => activePanel?.subscribe(listener) ?? (() => {}),
    () => activePanel !== undefined && activePanel.getSnapshot().activePanelId === panelId,
    () => false,
  )
  if (props.sessionId === undefined || !visible) return null
  return <ChangeListBody runtime={props.runtime} sessionId={props.sessionId} />
}

/** The strip itself, mounted only while its Session and panel are live. */
function ChangeListBody({ runtime, sessionId }: { runtime: CoderRuntime, sessionId: string }) {
  const rootPath = useWorkspaceRoot(runtime, sessionId)
  const scope = editorScopeOf(sessionId, rootPath)
  const changes = useStore(changesOf(scope))
  const dismissed = useStore(dismissedOf(scope))
  const counts = useStore(lineCountsOf(scope))
  const checkpoints = useStore(checkpointsOf(scope))
  const [open, setOpen] = useState(true)
  const [stats, setStats] = useState<Readonly<Record<string, ChangedFileStat>>>({})
  // Line deltas move while the agent keeps writing the same file, so the rows
  // refresh on their own even when the set of files does not change.
  const [tick, setTick] = useState(0)
  // Reverting needs a baseline: without a repository the only "undo" would be
  // deleting every file, which the strip must not offer behind one click.
  const [hasBaseline, setHasBaseline] = useState<boolean | undefined>(undefined)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  /** Line delta of one row: Git's numstat when it has one, the Host's write counts otherwise. */
  const statOf = (path: string): ChangedFileStat | undefined => {
    const stat = stats[path]
    if (stat !== undefined) return stat
    const count = counts.get(path)
    if (count === undefined || (count.before === undefined && count.after === undefined)) return undefined
    return { added: count.after ?? 0, deleted: count.before ?? 0 }
  }

  const rows = useMemo(() => {
    const out: ChangeRow[] = []
    for (const [path, kind] of changes) {
      if (dismissed.has(path)) continue
      const directory = dirName(path)
      out.push({
        path,
        name: baseName(path),
        where: directory === '' ? '' : `${rootPath === '' ? '' : `${rootPath}/`}${directory}`,
        kind,
      })
    }
    const size = (path: string): number => {
      const stat = statOf(path)
      return stat === undefined ? 0 : stat.added + stat.deleted
    }
    return out.sort((left, right) => size(right.path) - size(left.path) || ORDER[left.kind] - ORDER[right.kind]
      || left.path.localeCompare(right.path))
  }, [changes, dismissed, rootPath, stats, counts])

  // A short debounce: the agent writes many files in a burst, and one status
  // call per burst is enough to label every row.
  const signature = rows.map(row => row.path).join('\n')
  useEffect(() => {
    const diffStat = runtime.files.diffStat
    // Without a repository Git has no numstat to offer; the Host's write counts
    // are already the right numbers and are used instead.
    if (diffStat === undefined || signature === '' || hasBaseline === false) {
      setStats({})
      return
    }
    const paths = signature.split('\n')
    let cancelled = false
    const timer = setTimeout(() => {
      void diffStat(sessionId, paths).then((value) => {
        if (!cancelled) setStats(value)
      }).catch(() => { if (!cancelled) setStats({}) })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [runtime, sessionId, signature, tick, hasBaseline])

  // Follow a running agent: the same files gain and lose lines until the turn
  // is done, and a commit made outside the editor removes rows.
  useEffect(() => {
    if (signature === '') return
    const timer = setInterval(() => setTick(value => value + 1), 1500)
    return () => clearInterval(timer)
  }, [signature])

  useEffect(() => {
    const vcs = runtime.files.vcs
    if (vcs === undefined) {
      setHasBaseline(undefined)
      return
    }
    let cancelled = false
    void vcs(sessionId).then((status) => {
      if (!cancelled) setHasBaseline(status.repository)
    }).catch(() => { if (!cancelled) setHasBaseline(undefined) })
    return () => { cancelled = true }
  }, [runtime, sessionId, signature])

  // A confirmation that is never answered expires, so the strip goes back to
  // its normal state instead of waiting forever.
  useEffect(() => {
    if (!confirming) return
    const timer = setTimeout(() => setConfirming(false), 4000)
    return () => clearTimeout(timer)
  }, [confirming])

  if (rows.length === 0) return null

  const openPath = (path: string): void => { transcriptOpenerOf(sessionId)?.(path) }

  const keep = (): void => {
    dismissChanges(scope, rows.map(row => row.path))
    acceptCheckpoint(scope)
    setConfirming(false)
    // The polling sync filters accepted paths on its next pass; asking now
    // drops them from the explorer immediately.
    requestChangeSync(scope)
  }

  const revert = async (): Promise<void> => {
    if (hasBaseline === false) return
    if (!confirming) {
      setConfirming(true)
      return
    }
    setConfirming(false)
    setBusy(true)
    setError(undefined)
    try {
      await runtime.files.revert?.(sessionId, rows.map(row => row.path))
      clearChanges(scope)
      clearDismissed(scope)
      requestChangeSync(scope)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const review = (): void => {
    const first = rows[0]
    if (first !== undefined) openPath(first.path)
  }

  return (
    <section className="dc-changes" aria-label="文件修改">
      <div className="dc-changes-head">
        <button
          type="button"
          className="dc-changes-toggle"
          aria-expanded={open}
          aria-label={open ? '折叠文件修改列表' : '展开文件修改列表'}
          onClick={() => setOpen(value => !value)}
        >
          <Icon name={open ? 'chevron' : 'chevron-right'} size={10} />
          <span className="dc-changes-count">{rows.length} 个文件</span>
        </button>
        <span className="dc-changes-checkpoint">检查点 {checkpoints + 1}</span>
        <span className="dc-spacer" />
        <button type="button" className="dc-changes-action" data-kind="keep" onClick={keep}>保留</button>
        <button
          type="button"
          className="dc-changes-action"
          data-kind="revert"
          data-confirming={confirming || undefined}
          disabled={busy || hasBaseline === false}
          title={hasBaseline === false ? '工作区不在 Git 仓库中，没有可恢复的基线' : '恢复到基线（已跟踪文件还原，新增文件删除）'}
          onClick={() => { void revert() }}
        >
          {confirming ? '确认撤销' : '撤销'}
        </button>
        <button type="button" className="dc-changes-action" data-kind="review" onClick={review}>查看变更</button>
      </div>
      {error !== undefined && <p className="dc-changes-error" role="alert">{error}</p>}
      {open && (
        <ul className="dc-changes-list">
          {rows.map((row) => {
            const stat = statOf(row.path)
            return (
              <li key={row.path}>
                <button type="button" className="dc-changes-row" title={row.path} onClick={() => openPath(row.path)}>
                  <FileIcon name={row.name} kind="file" />
                  <span className="dc-changes-name" data-change={row.kind}>{row.name}</span>
                  {row.where !== '' && <span className="dc-changes-path">{row.where}</span>}
                  <span className="dc-spacer" />
                  {stat === undefined
                    ? <span className="dc-changes-stat" data-empty="true">…</span>
                    : stat.binary === true
                      ? <span className="dc-changes-stat" data-empty="true">二进制</span>
                      : (
                        <>
                          <span className="dc-changes-added">+{stat.added}</span>
                          <span className="dc-changes-deleted">-{stat.deleted}</span>
                        </>
                      )}
                  <span className="dc-changes-open" aria-hidden="true"><Icon name="chevron-right" size={10} /></span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
