/**
 * The workspace root of one Session, as every chat-side surface needs it.
 *
 * The Session list carries the working directory when its projection is
 * available; a bare Session, or a list projection that omits it, leaves the
 * Host's own resolution as the fallback. The explorer, the editor scope and the
 * change surfaces all key their stores by this one string, so it is resolved
 * here once instead of in each component.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CoderRuntime } from '../services.ts'

/**
 * Resolve one Session's workspace root.
 * @param runtime - workbench services.
 * @param sessionId - Session whose workspace is asked for.
 * @returns the absolute root, or an empty string while it is still resolving.
 */
export function useWorkspaceRoot(runtime: CoderRuntime, sessionId: string): string {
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
    }).catch(() => { /* the surface simply stays hidden until a root resolves */ })
    return () => { cancelled = true }
  }, [runtime, sessionId, root])
  return root !== '' ? root : fallback
}
