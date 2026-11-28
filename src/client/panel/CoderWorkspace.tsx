/**
 * The session-scoped workbench: explorer, editor, conversation and terminal.
 *
 * It is a session-scoped slot so the embedded Conversation Factory inherits
 * this Session's binding without the workbench reaching for the Session
 * standard kit itself.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { CoderRuntime } from '../services.ts'
import { CoderError } from '../services.ts'
import { baseName, layoutStore, useStore } from '../store.ts'
import type { SessionListLike, SlotStandardProps } from '../types.ts'
import { Explorer } from '../explorer/Explorer.tsx'
import { EditorArea } from '../editor/EditorArea.tsx'
import { ChatPane } from '../chat/ChatPane.tsx'
import { TerminalPane } from '../terminal/TerminalPane.tsx'
import { Icon } from '../ui/Icon.tsx'

/** Props the session-scoped registration composes. */
export interface CoderWorkspaceProps extends SlotStandardProps {
  readonly runtime: CoderRuntime
  readonly useSessions?: <T>(select: (state: SessionListLike) => T) => T
}

/** Frame width below which the explorer folds into its 48px icon rail. */
const EXPLORER_RAIL_BREAKPOINT = 960

/** A drag handle is one pointer gesture writing one layout field. */
function useSplitter(apply: (delta: number) => void) {
  const active = useRef(false)
  const origin = useRef(0)
  const [dragging, setDragging] = useState(false)
  const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    active.current = true
    origin.current = event.clientX + event.clientY
    setDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }, [])
  const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!active.current) return
    const position = event.clientX + event.clientY
    apply(position - origin.current)
    origin.current = position
  }, [apply])
  const end = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!active.current) return
    active.current = false
    setDragging(false)
    event.currentTarget.releasePointerCapture(event.pointerId)
  }, [])
  return { dragging, onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end }
}

/** Workbench component. */
export function CoderWorkspace({
  runtime, sessionId, renderFactorySlot, useSession, useSessions, useConversation,
}: CoderWorkspaceProps) {
  const layout = useStore(layoutStore)
  const [openTarget, setOpenTarget] = useState<{ path: string, nonce: number } | undefined>(undefined)
  const [activePath, setActivePath] = useState<string | undefined>(undefined)
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set())
  const [cursor, setCursor] = useState({ line: 1, column: 1 })
  // Folder the next terminal tab starts in, set by the explorer's context menu.
  const [terminalCwd, setTerminalCwd] = useState<{ dir: string, nonce: number } | undefined>(undefined)
  const [toast, setToast] = useState<{ kind: 'info' | 'error', text: string } | undefined>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const summary = useSessions?.(state => sessionId === undefined ? undefined : state.byId[sessionId])
  const summaryRoot = summary?.projectionValues?.workingDirectory ?? summary?.cwd ?? ''
  const [hostRoot, setHostRoot] = useState<string | undefined>(undefined)
  const title = summary?.displayTitle ?? 'Agent 对话'

  // Session summaries do not always carry a working directory (a bare Session,
  // or a list projection that omits it), so fall back to the Host's own
  // resolution of the Session workspace root.
  useEffect(() => {
    if (sessionId === undefined) return
    if (summaryRoot !== '') {
      setHostRoot(undefined)
      return
    }
    let cancelled = false
    void runtime.files.root(sessionId).then((root) => {
      if (!cancelled) setHostRoot(root)
    }).catch((error: unknown) => {
      if (!(error instanceof CoderError)) console.error('[dsh-coder] could not resolve the workspace root:', error)
    })
    return () => { cancelled = true }
  }, [runtime, sessionId, summaryRoot])

  const rootPath = summaryRoot !== '' ? summaryRoot : hostRoot ?? ''

  const notify = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setToast({ kind, text })
    if (timer.current !== undefined) clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(undefined), 3200)
  }, [])

  useEffect(() => () => { if (timer.current !== undefined) clearTimeout(timer.current) }, [])

  const onError = useCallback((message: string) => { notify(message, 'error') }, [notify])
  const onNotice = useCallback((message: string) => { notify(message) }, [notify])

  const openFile = useCallback((path: string) => {
    setOpenTarget({ path, nonce: Date.now() })
    setChanged((current) => {
      if (!current.has(path)) return current
      const next = new Set(current)
      next.delete(path)
      return next
    })
  }, [])

  const markChanged = useCallback((path: string) => {
    setChanged(current => new Set(current).add(path))
  }, [])

  const onCursor = useCallback((line: number, column: number) => {
    setCursor({ line, column })
  }, [])

  /** Open the dock's terminal on one workspace folder. */
  const openTerminalAt = useCallback((path: string) => {
    if (sessionId === undefined) return
    void runtime.files.absolute(sessionId, path).then((dir) => {
      // A new nonce makes the pane open a tab even when the folder repeats.
      setTerminalCwd({ dir, nonce: Date.now() })
      layoutStore.set(current => ({ ...current, terminalOpen: true }))
    }).catch((error: unknown) => {
      onError(error instanceof CoderError ? error.message : String(error))
    })
  }, [runtime, sessionId, onError])

  const explorerSplitter = useSplitter((delta) => {
    layoutStore.set(current => ({
      ...current,
      explorerWidth: Math.min(460, Math.max(180, current.explorerWidth + delta)),
    }))
  })
  const chatSplitter = useSplitter((delta) => {
    layoutStore.set(current => ({
      ...current,
      chatWidth: Math.min(640, Math.max(300, current.chatWidth - delta)),
    }))
  })
  const terminalSplitter = useSplitter((delta) => {
    layoutStore.set(current => ({
      ...current,
      terminalHeight: Math.min(560, Math.max(120, current.terminalHeight - delta)),
    }))
  })

  const breadcrumbs = useMemo(() => {
    if (activePath === undefined) return []
    const parts = activePath.split('/').filter(Boolean)
    return parts.length > 4 ? ['…', ...parts.slice(-4)] : parts
  }, [activePath])

  // A narrow workbench folds the explorer into a 48px icon rail that reveals
  // its full tree on hover, so the editor keeps a usable width.
  const frame = useRef<HTMLDivElement | null>(null)
  const [frameWidth, setFrameWidth] = useState(0)
  useLayoutEffect(() => {
    const element = frame.current
    if (element === null) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setFrameWidth(Math.round(entry.contentRect.width))
    })
    observer.observe(element)
    setFrameWidth(Math.round(element.getBoundingClientRect().width))
    return () => observer.disconnect()
  }, [])
  const explorerNarrow = frameWidth > 0 && frameWidth < EXPLORER_RAIL_BREAKPOINT

  if (sessionId === undefined) {
    return (
      <div className="dc-root" data-dsh-coder-root="">
        <div className="dc-panel-empty"><h2>还没有选中会话</h2><p>先在左侧选择或新建一个会话，代码模式会跟随该会话的工作区。</p></div>
      </div>
    )
  }

  return (
    <div ref={frame} className="dc-root" data-dsh-coder-root="">
      <header className="dc-topbar">
        <button
          type="button"
          className="dc-iconbtn"
          data-active={layout.explorerOpen}
          onClick={() => layoutStore.set(current => ({ ...current, explorerOpen: !current.explorerOpen }))}
          title="切换资源管理器 (Cmd/Ctrl+B)"
          aria-label="切换资源管理器"
        >
          <Icon name="explorer" />
        </button>
        <div className="dc-crumbs" aria-label="当前文件">
          {breadcrumbs.length === 0
            ? <span className="dc-crumb">{rootPath === '' ? '工作区' : baseName(rootPath)}</span>
            : breadcrumbs.map((part, index) => (
              <span key={`${part}-${index}`} className="dc-crumb">
                {index > 0 && <span className="dc-crumb-sep"> / </span>}
                {part}
              </span>
            ))}
        </div>
        <span className="dc-spacer" />
        <button
          type="button"
          className="dc-iconbtn"
          data-active={layout.terminalOpen}
          onClick={() => layoutStore.set(current => ({ ...current, terminalOpen: !current.terminalOpen }))}
          title="切换终端 (Cmd/Ctrl+J)"
          aria-label="切换终端"
        >
          <Icon name="terminal" />
        </button>
        <button
          type="button"
          className="dc-iconbtn"
          onClick={() => runtime.openConversation()}
          title="返回 Agent 模式"
          aria-label="返回 Agent 模式"
        >
          <Icon name="back" />
          <span>Agent</span>
        </button>
      </header>

      <div className="dc-body">
        {layout.explorerOpen && (
          <>
            <div style={{ width: explorerNarrow ? 48 : layout.explorerWidth, flex: '0 0 auto', display: 'flex', minWidth: 0 }}>
              <Explorer
                runtime={runtime}
                sessionId={sessionId}
                rootPath={rootPath}
                selectedPath={activePath}
                changedPaths={changed}
                narrow={explorerNarrow}
                onOpen={openFile}
                onOpenTerminal={openTerminalAt}
                onError={onError}
              />
            </div>
            {!explorerNarrow && (
              <div
                className="dc-splitter"
                role="separator"
                aria-orientation="vertical"
                aria-label="调整资源管理器宽度"
                data-dragging={explorerSplitter.dragging}
                onPointerDown={explorerSplitter.onPointerDown}
                onPointerMove={explorerSplitter.onPointerMove}
                onPointerUp={explorerSplitter.onPointerUp}
                onPointerCancel={explorerSplitter.onPointerCancel}
                onDoubleClick={() => layoutStore.set(current => ({ ...current, explorerWidth: 264 }))}
              />
            )}
          </>
        )}

        <div className="dc-maincol">
          <EditorArea
            runtime={runtime}
            sessionId={sessionId}
            openTarget={openTarget}
            onError={onError}
            onNotice={onNotice}
            onFileChanged={markChanged}
            onCursor={onCursor}
            onActivePath={setActivePath}
          />
          {layout.terminalOpen && (
            <>
              <div
                className="dc-splitter dc-splitter-h"
                role="separator"
                aria-orientation="horizontal"
                aria-label="调整终端高度"
                data-dragging={terminalSplitter.dragging}
                onPointerDown={terminalSplitter.onPointerDown}
                onPointerMove={terminalSplitter.onPointerMove}
                onPointerUp={terminalSplitter.onPointerUp}
                onPointerCancel={terminalSplitter.onPointerCancel}
              />
              <TerminalPane
                runtime={runtime}
                sessionId={sessionId}
                height={layout.terminalHeight}
                cwd={terminalCwd}
                onError={onError}
                onClose={() => layoutStore.set(current => ({ ...current, terminalOpen: false }))}
              />
            </>
          )}
        </div>

        <div
          className="dc-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整对话宽度"
          data-dragging={chatSplitter.dragging}
          onPointerDown={chatSplitter.onPointerDown}
          onPointerMove={chatSplitter.onPointerMove}
          onPointerUp={chatSplitter.onPointerUp}
          onPointerCancel={chatSplitter.onPointerCancel}
          onDoubleClick={() => layoutStore.set(current => ({ ...current, chatWidth: 420 }))}
        />
        <div style={{ width: layout.chatWidth, flex: '0 0 auto', display: 'flex', minWidth: 0 }}>
          <ChatPane
            renderFactorySlot={renderFactorySlot as ((name: string, props: object, opts?: object) => ReactNode) | undefined}
            sessionId={sessionId}
            useSession={useSession}
            useConversation={useConversation}
            useSessions={useSessions}
            title={title}
            onWorkspaceSelected={(workspaceId, adopt) => runtime.openWorkspace(workspaceId, adopt)}
            onBack={() => runtime.openConversation()}
          />
        </div>
      </div>

      <footer className="dc-status">
        <span>{rootPath === '' ? '未绑定工作区' : baseName(rootPath)}</span>
        <span>行 {cursor.line}，列 {cursor.column}</span>
        <span>{activePath === undefined ? '—' : baseName(activePath)}</span>
        <span className="dc-spacer" />
        {changed.size > 0 && <span className="dc-status-warn">{changed.size} 个文件被 Agent 修改</span>}
        <span className="dc-status-ok">dsh-coder</span>
      </footer>

      {toast !== undefined && (
        <div className="dc-toast" data-kind={toast.kind} role="status">{toast.text}</div>
      )}
    </div>
  )
}

/** Re-export for the panel that composes the provider. */
export type { CoderError }
