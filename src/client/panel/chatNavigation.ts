/**
 * Chat-column navigation: start a Session, switch Session, open Settings.
 *
 * The chat header mirrors what the shipped Conversation header offers, but it
 * lives inside the workbench, where the layout has no Session list and no
 * Settings entry. Two Host behaviours have to be handled rather than just
 * forwarded:
 *
 * - `startSession` / `openSession` end with `layout.selectPanel(null)`, so a new
 *   chat started from the workbench would eject the user to the plain
 *   conversation view. The panel is taken back once the navigation lands.
 * - Settings has no programmatic entry at all: the shell publishes
 *   `openSettings` only as props of the single-occupant `settings.launcher` /
 *   `settings.notice` slots that the account plugin already owns. The shortcut
 *   the shell binds is therefore replayed.
 */
import type { SessionListLike, Source } from '../types.ts'

/** Navigation state the layout publishes for the selected central panel. */
interface PanelSnapshot {
  readonly activePanelId: string | null
}

/** Layout actions and sources this module reads. */
interface LayoutLike {
  selectPanel(panelId: string | null): void
  /** Absent on older clients, which simply means the panel cannot be restored. */
  readonly panelInfo?: Source<PanelSnapshot> | undefined
}

/** Workspace navigation the chat header drives. */
export interface WorkspaceNavigationLike {
  /** Open a new Session, inheriting the current or most recent Workspace. */
  startSession(): void
  /** Reveal one existing Session. */
  openSession(sessionId: string): void
}

/** What the chat column calls. */
export interface ChatNavigation {
  startSession(): void
  openSession(sessionId: string): void
  openSettings(): void
}

/** Collaborators of {@link createChatNavigation}. */
export interface ChatNavigationOptions {
  /** This panel's `main` registration key. */
  readonly panelId: string
  readonly sessions: { readonly list: Source<SessionListLike> }
  readonly layout: LayoutLike
  /** Lazily resolved: the Workspace UI is optional in some compositions. */
  readonly workspace: () => WorkspaceNavigationLike | undefined
}

/** How long a navigation may keep the panel closed before the watch gives up. */
const RESTORE_WINDOW = 4000

/**
 * Session the main view retains right now.
 * @param sessions - Session service slice.
 * @returns the retained Session id, or undefined when the view shows none.
 */
function mainSessionId(sessions: { readonly list: Source<SessionListLike> }): string | undefined {
  const { byId } = sessions.list.getSnapshot()
  return Object.values(byId).find(summary => (summary.retainedBy?.mainView ?? 0) > 0)?.id
}

/**
 * Chat-column navigation bound to one workbench panel.
 * @param options - panel id plus the sources it observes.
 * @returns the actions the chat header calls.
 */
export function createChatNavigation(options: ChatNavigationOptions): ChatNavigation {
  const { panelId, sessions, layout, workspace } = options

  /**
   * Take the panel back after a navigation that revealed the Conversation.
   *
   * `replaceMain` commits the new Session and only then sends the layout back to
   * the Conversation, so a re-selection made now lands after it. The watch stops
   * as soon as the panel is selected again — or after {@link RESTORE_WINDOW},
   * which restores the user's deliberate exit if they make one instead.
   */
  function keepPanel(): void {
    const info = layout.panelInfo
    if (info === undefined) return
    const before = mainSessionId(sessions)
    // A reused blank Session keeps its id, but creating it still rewrites the
    // list, so any list change after the click proves the navigation moved.
    let touched = false
    let stop = (): void => {}
    const deadline = setTimeout(() => { stop() }, RESTORE_WINDOW)
    const offList = sessions.list.subscribe(() => { touched = true })
    const offPanel = info.subscribe(() => {
      if (info.getSnapshot().activePanelId === panelId) {
        stop()
        return
      }
      if (!touched && mainSessionId(sessions) === before) return
      try {
        layout.selectPanel(panelId)
      } catch (_closed) {
        // The panel is no longer registered (composition changed): give up.
        stop()
      }
    })
    stop = () => {
      clearTimeout(deadline)
      offList()
      offPanel()
    }
  }

  return {
    startSession() {
      const navigation = workspace()
      if (navigation === undefined) return
      keepPanel()
      navigation.startSession()
    },
    openSession(sessionId: string) {
      const navigation = workspace()
      if (navigation === undefined) return
      keepPanel()
      navigation.openSession(sessionId)
    },
    openSettings() {
      openSettingsDialog()
    },
  }
}

/**
 * Open the shipped Settings surface by replaying its shortcut.
 *
 * The shell binds `primary+Comma` on the desktop builds and `primary+Alt+Comma`
 * on the web builds; the resolver rejects a non-matching modifier set, so both
 * are dispatched and exactly one is expected to answer.
 * @param target - element the key events are dispatched on.
 */
export function openSettingsDialog(target: Document = document): void {
  const apple = /mac/i.test(globalThis.navigator?.userAgent ?? '')
  for (const altKey of [true, false]) {
    target.dispatchEvent(new KeyboardEvent('keydown', {
      key: ',',
      code: 'Comma',
      metaKey: apple,
      ctrlKey: !apple,
      altKey,
      bubbles: true,
      cancelable: true,
    }))
  }
}
