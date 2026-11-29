/**
 * History dropdown of the chat column: the Session catalog as a menu.
 *
 * The official picker lives in the left sidebar, which the workbench folds away,
 * so the column offers the same catalog in place. Rows come from the standard
 * `useSessions` hook the slot registration already hands down; ordering and
 * filtering live in `history.ts`.
 */
import { useEffect, useRef, useState } from 'react'
import { historyEntries, relativeTime } from './history.ts'
import type { SessionListLike } from '../types.ts'
import { Icon } from '../ui/Icon.tsx'

/** Props of the history dropdown. */
export interface HistoryMenuProps {
  readonly useSessions: <T>(select: (state: SessionListLike) => T) => T
  /** Session the workbench shows, marked in the list. */
  readonly sessionId?: string | undefined
  /** Open one Session from the list. */
  onOpen(sessionId: string): void
}

/** History dropdown. */
export function HistoryMenu({ useSessions, sessionId, onOpen }: HistoryMenuProps) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement | null>(null)
  const entries = historyEntries(useSessions(state => state))
  const now = Date.now()

  // A menu inside a narrow column has to close on any gesture that leaves it.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target
      if (target instanceof Node && wrap.current?.contains(target) === true) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  return (
    <span className="dc-history-wrap" ref={wrap}>
      <button
        type="button"
        className="dc-iconbtn"
        data-active={open}
        aria-haspopup="menu"
        aria-expanded={open}
        title="历史会话"
        aria-label="历史会话"
        onClick={() => setOpen(value => !value)}
      >
        <Icon name="history" />
      </button>
      {open && (
        <div className="dc-menu dc-history" role="menu" aria-label="历史会话">
          {entries.length === 0
            ? <p className="dc-history-empty">还没有会话</p>
            : entries.map(entry => (
              <button
                key={entry.id}
                type="button"
                role="menuitemradio"
                aria-checked={entry.id === sessionId}
                className="dc-menu-item dc-history-item"
                onClick={() => {
                  setOpen(false)
                  if (entry.id !== sessionId) onOpen(entry.id)
                }}
              >
                <span className="dc-menu-check">{entry.id === sessionId && <Icon name="check" size={11} />}</span>
                <span className="dc-history-title">{entry.blank ? '新会话' : entry.title}</span>
                {entry.running && <span className="dc-history-running" title="运行中" aria-label="运行中" />}
                <span className="dc-menu-hint">{relativeTime(entry.updatedAt, now)}</span>
              </button>
            ))}
        </div>
      )}
    </span>
  )
}
