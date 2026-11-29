/**
 * Root-scoped workbench panel: it owns the Session provider seat and the
 * no-session state, while the actual three-column layout lives in the
 * session-scoped `dsh-coder.workspace` slot.
 *
 * Showing the workbench also folds the shell's left sidebar away: the panel
 * takes the whole frame below the top bar, and the sidebar's expand control is
 * the top-left seat that stays. Leaving the workbench restores the sidebar the
 * user had before entering.
 */
import { useEffect, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import type { CoderRuntime } from '../services.ts'
import type { SessionReferenceLike, SlotStandardProps } from '../types.ts'

/** Props the root registration composes. */
export interface CodeModePanelProps extends SlotStandardProps {
  readonly runtime: CoderRuntime
}

/** Session currently shown by the main view, if any. */
function currentSessionId(runtime: CoderRuntime): string | undefined {
  const list = runtime.sessions.list.getSnapshot()
  const rows = Object.values(list.byId)
  const main = rows.find(row => (row.retainedBy?.mainView ?? 0) > 0)
  return main?.id
}

/** Code mode panel. */
export function CodeModePanel({ runtime, renderSlot, SessionProvider }: CodeModePanelProps) {
  const sessionId = useSyncExternalStore(
    listener => runtime.sessions.list.subscribe(listener),
    () => currentSessionId(runtime),
    () => undefined,
  )

  // The scope provider binds to an *owned reference*, not a bare id: holding
  // it also keeps this Session's client generation alive while the panel shows.
  const [reference, setReference] = useState<SessionReferenceLike | undefined>(undefined)
  useLayoutEffect(() => {
    if (sessionId === undefined) {
      setReference(undefined)
      return
    }
    const next = runtime.sessions.retain(sessionId, { source: 'dshCoder' })
    setReference(next)
    return () => {
      next.release()
      setReference(current => current === next ? undefined : current)
    }
  }, [runtime, sessionId])

  // From here on a transcript file link belongs to this panel's editor: the
  // conversation asks the right Sidebar to open it, and this layout has no such
  // surface. Installing on mount also means every service it observes is up.
  useEffect(() => { runtime.installTranscriptFileBridge?.() }, [runtime])

  // Fold the sidebar once on entry and restore it on exit. The frame publishes
  // its folded state as an attribute, so this reads the real presentation
  // instead of toggling blindly (the layout service exposes a toggle only).
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    const folded = (): boolean => document.querySelector('[data-sidebar-collapsed]') !== null
    const wasFolded = folded()
    if (!wasFolded) runtime.toggleSidebar()
    return () => {
      // A sidebar the user re-opened (or re-folded) meanwhile is left alone.
      if (!wasFolded && folded()) runtime.toggleSidebar()
    }
  }, [runtime])

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'e') {
        event.preventDefault()
        runtime.openConversation()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [runtime])

  const empty = () => (
    <div className="dc-root" data-dsh-coder-root="">
      <div className="dc-panel-empty">
        <h2>代码模式</h2>
        <p>
          没有可用的会话。先在左侧选择一个工作区或会话，再进入代码模式；
          资源管理器、编辑器和对话面板都会跟随该会话的工作目录。
        </p>
        <button type="button" className="dc-iconbtn" data-primary="true" onClick={() => runtime.openConversation()}>
          返回对话界面
        </button>
      </div>
    </div>
  )

  if (SessionProvider === undefined || renderSlot === undefined) {
    return empty()
  }

  const target = reference !== undefined && reference.sessionId === sessionId ? reference : undefined

  return (
    <div className="dc-root">
      <SessionProvider session={target as unknown} empty={empty}>
        {renderSlot('dsh-coder.workspace', {}) as ReactNode}
      </SessionProvider>
    </div>
  )
}
