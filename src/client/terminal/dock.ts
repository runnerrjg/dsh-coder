/**
 * Terminal docks, kept outside React.
 *
 * Leaving code mode replaces the whole main panel, so the workbench unmounts.
 * A dock that lived in component state would dispose every emulator and its
 * attachment on the way out, and the next visit would start a brand new shell —
 * the terminal looked released the moment the user switched to the Agent and
 * back. The dock therefore lives here, keyed by Session: emulator, attachment
 * stream, scrollback, tab order and the active/split choice all survive a panel
 * switch, and only an explicit close (or a page reload) ends a shell.
 */
import type { FitAddon } from '@xterm/addon-fit'
import type { Terminal } from '@xterm/xterm'
import { createStore, type Store } from '../store.ts'
import type { TerminalHandle } from '../types.ts'

/** One live terminal, either a tab or the right half of a split dock. */
export interface TerminalTab {
  readonly key: string
  readonly remoteId: string
  readonly term: Terminal
  readonly fit: FitAddon
  /** Own container; it is moved between panes instead of re-opening the emulator. */
  readonly host: HTMLDivElement
  /** Whether the emulator has been rendered into `host` yet. */
  opened: boolean
  /** Caption shown while the Host has not reported a shell title yet. */
  title: string
  handle?: TerminalHandle
  sequence: number
  disposed: boolean
  /** Folder to `cd` into once the shell announces itself with its snapshot. */
  pendingCwd?: string
}

/** One tab as the mounted dock renders it. */
export interface DockTab {
  readonly key: string
  readonly title: string
}

/** What a mounted dock shows; the emulators themselves stay in `live`. */
export interface DockSnapshot {
  readonly tabs: readonly DockTab[]
  readonly active?: string | undefined
  readonly split?: string | undefined
}

/** One Session's terminal dock, kept for the page lifetime. */
export interface TerminalDock {
  readonly sessionId: string
  /** Live emulators by tab key; the snapshot above carries only what is drawn. */
  readonly live: Map<string, TerminalTab>
  readonly store: Store<DockSnapshot>
  /** Numbering for the fallback captions, so a closed tab's number is not reused. */
  counter: number
  /** Whether the first terminal of this Session has been opened already. */
  started: boolean
  /**
   * Closes one shell on the Host. Registered while a dock is mounted, because
   * only the component has the runtime; without it a tab can still be dropped
   * locally, which is what an unmounted dock does.
   */
  closeShell?: (remoteId: string) => void
  /** Register a newly created tab; it lands in the split pane when asked. */
  add(tab: TerminalTab, asSplit: boolean): void
  /** Drop one tab from the snapshot, promoting its neighbour when it was active. */
  forget(key: string): void
  /** Repaint one caption after the shell reported a title. */
  retitle(key: string, title: string): void
  activate(key: string | undefined): void
  setSplit(key: string | undefined): void
}

/** Empty snapshot shared by every freshly created dock. */
function emptySnapshot(): DockSnapshot {
  return { tabs: [], active: undefined, split: undefined }
}

/** Docks by Session id, created on first use and kept until the page reloads. */
const docks = new Map<string, TerminalDock>()

/**
 * Terminal dock of one Session.
 * @param sessionId - Session whose shells belong to this dock.
 * @returns the dock, created on first use and reused by every later mount.
 */
export function dockOf(sessionId: string): TerminalDock {
  const existing = docks.get(sessionId)
  if (existing !== undefined) return existing

  const live = new Map<string, TerminalTab>()
  const store = createStore<DockSnapshot>(emptySnapshot())
  const dock: TerminalDock = {
    sessionId,
    live,
    store,
    counter: 0,
    started: false,
    add(tab, asSplit) {
      live.set(tab.key, tab)
      const current = store.getSnapshot()
      store.set({
        tabs: [...current.tabs.filter(candidate => candidate.key !== tab.key), { key: tab.key, title: tab.title }],
        active: asSplit ? current.active : tab.key,
        split: asSplit ? tab.key : current.split,
      })
    },
    forget(key) {
      live.delete(key)
      const current = store.getSnapshot()
      const tabs = current.tabs.filter(candidate => candidate.key !== key)
      store.set({
        tabs,
        // Closing the shown tab promotes its neighbour, the way an editor does.
        active: current.active === key ? tabs.at(-1)?.key : current.active,
        split: current.split === key ? undefined : current.split,
      })
    },
    retitle(key, title) {
      const tab = live.get(key)
      if (tab === undefined || tab.title === title) return
      tab.title = title
      const current = store.getSnapshot()
      store.set({
        ...current,
        tabs: current.tabs.map(candidate => candidate.key === key ? { ...candidate, title } : candidate),
      })
    },
    activate(key) {
      const current = store.getSnapshot()
      if (current.active === key) return
      store.set({ ...current, active: key })
    },
    setSplit(key) {
      const current = store.getSnapshot()
      if (current.split === key) return
      store.set({ ...current, split: key })
    },
  }
  docks.set(sessionId, dock)
  return dock
}

/**
 * End every shell of one Session and drop its dock.
 *
 * Panel switches never call this — that is the point of the cache. It is here
 * for an explicit teardown (and for tests), and it closes the Host-side shells
 * as well when a mounted dock registered how to.
 * @param sessionId - Session whose dock is being torn down.
 */
export function disposeDock(sessionId: string): void {
  const dock = docks.get(sessionId)
  if (dock === undefined) return
  docks.delete(sessionId)
  const closeShell = dock.closeShell
  for (const tab of dock.live.values()) {
    tab.disposed = true
    void tab.handle?.dispose()
    tab.term.dispose()
    closeShell?.(tab.remoteId)
  }
  dock.live.clear()
  dock.store.set(emptySnapshot())
}
