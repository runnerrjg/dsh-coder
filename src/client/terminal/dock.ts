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
  /**
   * Session that opened this shell. The Host owns PTYs per Session, so every
   * call for this tab goes through the Session that created it even after the
   * dock is shared with a newer chat in the same workspace.
   */
  readonly sessionId: string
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

/** One workspace's terminal dock, kept for the page lifetime. */
export interface TerminalDock {
  /**
   * Workspace root this dock belongs to — or `session:<id>` while that root is
   * still unknown. Mutated once by {@link dockFor} when the root arrives.
   */
  key: string
  /** Live emulators by tab key; the snapshot above carries only what is drawn. */
  readonly live: Map<string, TerminalTab>
  readonly store: Store<DockSnapshot>
  /** Numbering for the fallback captions, so a closed tab's number is not reused. */
  counter: number
  /** Whether the first terminal of this dock has been opened already. */
  started: boolean
  /**
   * Closes one shell on the Host. Registered while a dock is mounted, because
   * only the component has the runtime; without it a tab can still be dropped
   * locally, which is what an unmounted dock does. A tab outlives the Session
   * that opened it, so the Session travels with the call.
   */
  closeShell?: (sessionId: string, remoteId: string) => void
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

/** Docks by workspace root, created on first use and kept until the page reloads. */
const docks = new Map<string, TerminalDock>()

/** Which dock each Session was handed, so a revisit finds the same shells. */
const bySession = new Map<string, TerminalDock>()

/** Prefix of a dock keyed by a Session because its workspace root is unknown. */
const PLACEHOLDER = 'session:'

/**
 * Move a placeholder dock onto its workspace root.
 *
 * A Session opened before the workbench resolved its root attaches to a
 * `session:<id>` dock. Once the root arrives the dock adopts it, so a Session
 * created later in the same workspace joins these shells instead of opening a
 * second one — which is what a new chat in code mode used to do.
 * @param dock - dock handed to a Session.
 * @param root - workspace root of that Session, empty while unknown.
 */
function adoptRoot(dock: TerminalDock, root: string): void {
  if (root === '' || !dock.key.startsWith(PLACEHOLDER)) return
  // Another dock already owns this workspace (two roots were resolved in a
  // different order): keep this one where it is rather than steal the key.
  if (docks.has(root)) return
  docks.delete(dock.key)
  dock.key = root
  docks.set(root, dock)
}

/**
 * Dock the panel was showing last.
 *
 * A new chat usually inherits the workspace, and the workbench resolves that
 * root asynchronously, so the dock it should continue is the one on screen —
 * unless the new chat names a different root.
 */
let lastDock: TerminalDock | undefined

/**
 * Dock one Session in `root` should continue, if any.
 * @param root - workspace root of that Session, empty while unknown.
 * @returns the dock to reuse, or undefined when the Session needs its own.
 */
function reusable(root: string): TerminalDock | undefined {
  const exact = root === '' ? undefined : docks.get(root)
  if (exact !== undefined) return exact
  if (lastDock === undefined) return undefined
  // An unknown root cannot rule the previous dock out; a placeholder dock has no
  // workspace of its own yet, so `root` becomes its workspace.
  if (root === '' || lastDock.key.startsWith(PLACEHOLDER)) return lastDock
  return undefined
}

/**
 * Terminal dock of one Session's workspace.
 *
 * Terminals belong to the workspace, not to the conversation: a new chat in the
 * same folder keeps the shells, and another folder gets its own dock.
 * @param sessionId - Session the dock is shown for; it also opens new shells.
 * @param root - workspace root, empty while the workbench is still resolving it.
 * @returns the dock, created on first use and reused by every later mount.
 */
export function dockFor(sessionId: string, root: string): TerminalDock {
  const known = bySession.get(sessionId)
  if (known !== undefined) {
    // The root resolved after the dock was picked: a placeholder adopts it, but a
    // dock of another workspace is the wrong one — the Session was handed the
    // dock on screen before its own workspace was known.
    if (root !== '' && !known.key.startsWith(PLACEHOLDER) && known.key !== root) {
      const own = docks.get(root) ?? createDock(root)
      bySession.set(sessionId, own)
      lastDock = own
      return own
    }
    adoptRoot(known, root)
    lastDock = known
    return known
  }
  const reused = reusable(root)
  const dock = reused ?? createDock(root === '' ? `${PLACEHOLDER}${sessionId}` : root)
  adoptRoot(dock, root)
  bySession.set(sessionId, dock)
  lastDock = dock
  return dock
}

/**
 * Build one empty dock.
 * @param key - workspace root, or the placeholder key.
 * @returns the dock, already registered by its key.
 */
function createDock(key: string): TerminalDock {
  const live = new Map<string, TerminalTab>()
  const store = createStore<DockSnapshot>(emptySnapshot())
  const dock: TerminalDock = {
    key,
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
  docks.set(key, dock)
  return dock
}

/**
 * End every shell of one dock and forget it.
 *
 * Panel switches and Session switches never call this — that is the point of the
 * cache. It is here for an explicit teardown (and for tests), and it closes the
 * Host-side shells as well when a mounted dock registered how to.
 * @param key - dock key, i.e. the workspace root it adopted.
 */
export function disposeDock(key: string): void {
  const dock = docks.get(key)
  if (dock === undefined) return
  docks.delete(key)
  if (lastDock === dock) lastDock = undefined
  for (const [sessionId, candidate] of bySession) {
    if (candidate === dock) bySession.delete(sessionId)
  }
  const closeShell = dock.closeShell
  for (const tab of dock.live.values()) {
    tab.disposed = true
    void tab.handle?.dispose()
    tab.term.dispose()
    closeShell?.(tab.sessionId, tab.remoteId)
  }
  dock.live.clear()
  dock.store.set(emptySnapshot())
}
