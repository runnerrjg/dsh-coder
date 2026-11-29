/**
 * History list derivation: which Sessions the chat column offers, in what order,
 * and how their timestamps read.
 *
 * The panel shows the Host's Session catalog itself, so this is pure projection:
 * no fetching, no formatting locale beyond the hand-written Chinese labels the
 * rest of the workbench uses. Keeping it out of the component lets the ordering
 * and filtering rules be tested without a DOM.
 */
import type { SessionListLike, SessionSummaryLike } from '../types.ts'

/** One row of the history menu. */
export interface HistoryEntry {
  readonly id: string
  /** Human caption: the Session title, else its folder, else the id. */
  readonly title: string
  /** Last activity in epoch milliseconds, when the Host reported one. */
  readonly updatedAt?: number
  /** The Session awaits its first turn, so the row reads as "新会话". */
  readonly blank: boolean
  readonly running: boolean
}

/** Rows the menu shows at once; the rest stay reachable through search. */
const HISTORY_LIMIT = 24

/**
 * Caption of one Session.
 * @param summary - list row.
 * @returns the display title, else the working folder's name, else the id.
 */
function titleOf(summary: SessionSummaryLike): string {
  const title = summary.displayTitle?.trim()
  if (title !== undefined && title !== '') return title
  const folder = (summary.projectionValues?.workingDirectory ?? summary.cwd ?? '').replace(/\\/g, '/')
  const name = folder.replace(/\/+$/, '').split('/').pop()
  return name !== undefined && name !== '' ? name : summary.id
}

/**
 * Timestamp of one row for sorting, newest first.
 * @param summary - list row.
 * @param index - position in the Host's own order, used when no time is known.
 * @returns milliseconds since the epoch.
 */
function timeOf(summary: SessionSummaryLike, index: number): number {
  const stamp = summary.updatedAt
  // Undated rows keep the Host's order but never outrank a dated one.
  return typeof stamp === 'number' && Number.isFinite(stamp) ? stamp : index / 1000
}

/**
 * Sessions the history menu lists: the main conversations, newest first.
 *
 * Subagent children (`origin: 'subagent'`, or any row naming a parent) are part
 * of a conversation rather than a history of their own, so they are left out.
 * @param sessions - Session list snapshot.
 * @returns rows to render.
 */
export function historyEntries(sessions: SessionListLike): readonly HistoryEntry[] {
  const rows: { entry: HistoryEntry, time: number }[] = []
  for (const [index, id] of sessions.ids.entries()) {
    const summary = sessions.byId[id]
    if (summary === undefined) continue
    if (summary.origin === 'subagent' || summary.parentId !== undefined) continue
    rows.push({
      entry: {
        id,
        title: titleOf(summary),
        ...(summary.updatedAt === undefined ? {} : { updatedAt: summary.updatedAt }),
        blank: summary.blank === true,
        running: summary.running === true,
      },
      time: timeOf(summary, index),
    })
  }
  rows.sort((left, right) => right.time - left.time)
  return rows.slice(0, HISTORY_LIMIT).map(row => row.entry)
}

/**
 * Relative time for one history row.
 * @param stamp - last activity in epoch milliseconds, absent when unknown.
 * @param now - current time in milliseconds.
 * @returns a short label such as `刚刚`, `12 分钟前`, `3 天前`, or a date.
 */
export function relativeTime(stamp: number | undefined, now: number): string {
  if (stamp === undefined || !Number.isFinite(stamp)) return ''
  const elapsed = now - stamp
  // A clock that runs ahead of the Host's reads as "just now", not as a date.
  if (elapsed < 60_000) return '刚刚'
  const minutes = Math.floor(elapsed / 60_000)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} 天前`
  const date = new Date(stamp)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
