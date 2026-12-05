/**
 * Change card under a closing answer.
 *
 * A coding agent's reply usually ends with a line naming the files it wrote,
 * and the shipped transcript renders those names as plain prose links. This
 * card puts the same fact where the eye already lands at the end of a Turn: one
 * row per file with the Kind of change, its line delta, and a way into the
 * editor's review — the shape a coding agent's answer has in an IDE.
 *
 * It lives in the Chat turn tail, so it belongs to exactly one answer: a later
 * Turn shows its own files, and scrolling back keeps each answer's card with
 * it. The Turn's tool rows say which paths were written; the Host's mutation
 * record (through the decoration store) says whether each one was added,
 * modified, or deleted, and how many lines it moved.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { ChangedFileStat, CoderRuntime } from '../services.ts'
import {
  baseName, changesOf, dirName, editorScopeOf, lineCountsOf, transcriptOpenerOf, useStore,
} from '../store.ts'
import type { Source } from '../types.ts'
import { FileIcon } from '../ui/FileIcon.tsx'
import { Icon } from '../ui/Icon.tsx'
import type { ChatSnapshotLike, TurnChangeKind } from './turnMutations.ts'
import { parseTurnChanges, turnChangeSignature, workspaceRelative } from './turnMutations.ts'
import { useWorkspaceRoot } from './workspaceRoot.ts'

/** Copy for each Kind of change. */
const KIND_LABEL: Record<TurnChangeKind, string> = { added: '新增', modified: '修改', deleted: '删除' }

/** One row of the card after the Turn's paths and the Host's record are merged. */
interface TurnChangeRow {
  readonly path: string
  readonly name: string
  /** Directory after the name, relative to the workspace root. */
  readonly where: string
  readonly kind: TurnChangeKind
}

/** The closing Turn a card belongs to, as the Chat turn tail hands it over. */
export interface TurnLocationLike {
  /** Index of the Turn inside its Session. */
  readonly turn: number
}

/** Props of the turn-tail registration. */
export interface TurnChangesProps {
  readonly runtime: CoderRuntime
  readonly sessionId?: string | undefined
  /** Layout panel source, used to keep the card inside the code workbench. */
  readonly activePanel?: Source<{ readonly activePanelId: string | null }> | undefined
  /** `main` key of the workbench panel. */
  readonly panelId: string
  /** Closing Turn of the answer this card belongs to; a bare index is accepted too. */
  readonly turn?: TurnLocationLike | number | undefined
  /** The Chat view's own file opener, used when no workbench owns the link. */
  readonly openFile?: ((path: string) => void) | undefined
  /** Selector hook over the current Chat snapshot, delivered to every session slot. */
  readonly useChat?: (<T>(select: (snapshot: ChatSnapshotLike) => T) => T) | undefined
}

/**
 * Render the card, or nothing when the workbench is not on screen.
 * @param props - Session, runtime, the panel it belongs to and the closing Turn.
 * @returns the card, or null outside the code workbench.
 */
export function TurnChanges(props: TurnChangesProps) {
  const { activePanel, panelId } = props
  const visible = useSyncExternalStore(
    listener => activePanel?.subscribe(listener) ?? (() => {}),
    () => activePanel !== undefined && activePanel.getSnapshot().activePanelId === panelId,
    () => false,
  )
  if (props.sessionId === undefined || props.turn === undefined || props.useChat === undefined || !visible) return null
  return (
    <TurnChangesBody
      runtime={props.runtime}
      sessionId={props.sessionId}
      turn={typeof props.turn === 'number' ? props.turn : props.turn.turn}
      useChat={props.useChat}
      openFile={props.openFile}
    />
  )
}

/** The card itself, mounted only while its Session, Turn and panel are live. */
function TurnChangesBody({ runtime, sessionId, turn, useChat, openFile }: {
  runtime: CoderRuntime
  sessionId: string
  turn: number
  useChat: <T>(select: (snapshot: ChatSnapshotLike) => T) => T
  openFile?: ((path: string) => void) | undefined
}) {
  const rootPath = useWorkspaceRoot(runtime, sessionId)
  const scope = editorScopeOf(sessionId, rootPath)
  const changes = useStore(changesOf(scope))
  const counts = useStore(lineCountsOf(scope))
  const [stats, setStats] = useState<Readonly<Record<string, ChangedFileStat>>>({})
  const [open, setOpen] = useState(true)
  // The Turn's own tool rows, reduced to a signature the selector can compare.
  // The signature only moves when the set of written paths does, so streaming
  // prose inside the same answer does not re-run this card.
  const signature = useChat(snapshot => turnChangeSignature(snapshot, turn))

  const rows = useMemo(() => {
    const out: TurnChangeRow[] = []
    for (const file of parseTurnChanges(signature)) {
      const path = workspaceRelative(file.path, rootPath)
      if (path === '') continue
      const directory = dirName(path)
      out.push({
        path,
        name: baseName(path),
        where: directory === '' ? '' : `${rootPath === '' ? '' : `${rootPath}/`}${directory}`,
        // The Host's record saw the file on disk, so its Kind wins over what the
        // call argued; a write names a target without knowing whether it existed.
        kind: changes.get(path) ?? file.kind ?? 'modified',
      })
    }
    return out
  }, [signature, rootPath, changes])

  const paths = rows.map(row => row.path).join('\n')

  // Git's numstat is the only source of a real added/deleted pair; without a
  // repository the Host's line counts around the write are what remains, and
  // they are still better than no delta at all.
  useEffect(() => {
    const diffStat = runtime.files.diffStat
    if (diffStat === undefined || paths === '') {
      setStats({})
      return
    }
    const wanted = paths.split('\n')
    let cancelled = false
    const timer = setTimeout(() => {
      void diffStat(sessionId, wanted).then((value) => {
        if (!cancelled) setStats(value)
      }).catch(() => { if (!cancelled) setStats({}) })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // `counts` is a dependency on purpose: it moves while the agent keeps
    // writing the same file, which is when the deltas are worth re-reading.
  }, [runtime, sessionId, paths, counts])

  const first = rows[0]
  if (first === undefined) return null

  const statOf = (path: string): ChangedFileStat | undefined => {
    const stat = stats[path]
    if (stat !== undefined) return stat
    const count = counts.get(path)
    if (count === undefined || (count.before === undefined && count.after === undefined)) return undefined
    return { added: count.after ?? 0, deleted: count.before ?? 0 }
  }

  const openPath = (path: string): void => {
    const opener = transcriptOpenerOf(sessionId)
    if (opener !== undefined) {
      opener(path)
      return
    }
    openFile?.(path)
  }

  const single = rows.length === 1

  /** One file's row: glyph, name, Kind, line delta and the way in. */
  const renderRow = (row: TurnChangeRow, trailing?: ReactNode) => {
    const stat = statOf(row.path)
    const content = (
      <>
        <FileIcon name={row.name} kind="file" />
        <span className="dc-changes-name" data-change={row.kind}>{row.name}</span>
        <span className="dc-turn-changes-kind">{KIND_LABEL[row.kind]}</span>
        {!single && row.where !== '' && <span className="dc-changes-path">{row.where}</span>}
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
        {trailing}
      </>
    )
    const title = row.where === '' ? row.path : `${row.where}/${row.name}`
    // A deleted file has nothing to open, so its row states the fact instead of
    // offering a gesture that would only report it.
    return row.kind === 'deleted'
      ? <div className="dc-changes-row" data-flat="true" title={title}>{content}</div>
      : (
        <button type="button" className="dc-changes-row" title={title} onClick={() => openPath(row.path)}>
          {content}
        </button>
      )
  }

  return (
    <section className="dc-turn-changes" aria-label="本轮文件修改">
      {single
        ? (
          <ul className="dc-turn-changes-list">
            <li>
              {renderRow(first, first.kind === 'deleted'
                ? undefined
                : <span className="dc-turn-changes-review" aria-hidden="true">查看变更</span>)}
            </li>
          </ul>
        )
        : (
          <>
            <div className="dc-turn-changes-head">
              <button
                type="button"
                className="dc-turn-changes-toggle"
                aria-expanded={open}
                aria-label={open ? '折叠本轮文件修改' : '展开本轮文件修改'}
                onClick={() => setOpen(value => !value)}
              >
                <Icon name={open ? 'chevron' : 'chevron-right'} size={10} />
                <span className="dc-changes-count">{rows.length} 个文件已更改</span>
              </button>
              <span className="dc-spacer" />
              <button type="button" className="dc-turn-changes-review" onClick={() => openPath(first.path)}>
                查看变更
              </button>
            </div>
            {open && <ul className="dc-turn-changes-list">{rows.map(row => <li key={row.path}>{renderRow(row)}</li>)}</ul>}
          </>
        )}
    </section>
  )
}
