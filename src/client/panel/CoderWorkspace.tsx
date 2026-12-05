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
import {
  baseName, changesOf, editorScopeOf, layoutStore, provideTranscriptOpener, SETTINGS_TAB, tabsOf, useStore,
} from '../store.ts'
import type { SessionListLike, SlotStandardProps } from '../types.ts'
import { Explorer } from '../explorer/Explorer.tsx'
import { EditorArea } from '../editor/EditorArea.tsx'
import { ChatPane } from '../chat/ChatPane.tsx'
import { TerminalPane } from '../terminal/TerminalPane.tsx'
import { useChangeSync } from './changeSync.ts'
import { Icon } from '../ui/Icon.tsx'

/** Props the session-scoped registration composes. */
export interface CoderWorkspaceProps extends SlotStandardProps {
  readonly runtime: CoderRuntime
  readonly useSessions?: <T>(select: (state: SessionListLike) => T) => T
}

/** Frame width below which the explorer folds into its 48px icon rail. */
const EXPLORER_RAIL_BREAKPOINT = 960

/**
 * Turn a path written in the conversation into a workspace-relative one.
 *
 * Transcript links are written the way the agent saw the file: relative to the
 * Session directory, which is the workspace root, or absolute. The editor keys
 * every tab and every explorer row by the workspace-relative form, so an
 * absolute path inside the root is shortened; one outside it is not openable
 * here at all, because the Host route refuses to leave the workspace.
 * @param raw - label of the clicked file link.
 * @param root - absolute workspace root, empty while it is still resolving.
 * @returns the relative path, or undefined when the link leaves the workspace.
 */
function linkedPath(raw: string, root: string): string | undefined {
  let path = raw.trim().replace(/\\/g, '/')
  // `file.ts:12` and `file.ts:12:3` name a location in the same file.
  path = path.replace(/:\d+(?::\d+)?$/, '')
  if (path === '') return undefined
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '')
  if (base !== '' && path.startsWith(`${base}/`)) path = path.slice(base.length + 1)
  path = path.replace(/^\.\//, '')
  if (path.startsWith('/') || /^[a-z]:\//i.test(path)) return undefined
  return path
}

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

  // Decorations belong to the workspace, like the tabs: the explorer, the tab
  // strip and the status bar all read this one map.
  const scope = useMemo(
    () => sessionId === undefined ? 'unbound' : editorScopeOf(sessionId, rootPath),
    [sessionId, rootPath],
  )
  const changes = useStore(changesOf(scope))
  // The workbench owns the polling, not the explorer: the change list must
  // keep following the agent even while the tree is folded away. A running
  // turn is polled tighter, since that is when files are being written.
  useChangeSync(runtime, sessionId, scope, summary?.running === true)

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
  }, [])

  // Settings is a tab in the editor column, not a modal: opening it leaves the
  // rest of the workbench visible, and closing the tab closes the surface.
  const openSettingsTab = useCallback((): void => {
    const store = tabsOf(scope)
    store.set(current => current.paths.includes(SETTINGS_TAB)
      ? { ...current, active: SETTINGS_TAB }
      : { paths: [...current.paths, SETTINGS_TAB], active: SETTINGS_TAB })
  }, [scope])

  // A save from the editor is the user's own edit, not the agent's: the change
  // list and its colors come from the Host's file-tool record alone.
  const markChanged = useCallback((_path: string) => {}, [])

  /** Open a transcript file link in the editor column. */
  const openLinkedFile = useCallback((raw: string) => {
    const path = linkedPath(raw, rootPath)
    if (path === undefined) {
      onError('只能打开当前工作区内的文件')
      return
    }
    openFile(path)
  }, [onError, openFile, rootPath])

  const onCursor = useCallback((line: number, column: number) => {
    setCursor({ line, column })
  }, [])

  // While this workbench is mounted, transcript file links arrive here with the
  // path the Markdown renderer resolved, instead of going to the right Sidebar.
  useEffect(
    () => (sessionId === undefined ? undefined : provideTranscriptOpener(sessionId, openLinkedFile)),
    [sessionId, openLinkedFile],
  )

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
          <div className="dc-editor-host">
            <EditorArea
              runtime={runtime}
              sessionId={sessionId}
              rootPath={rootPath}
              openTarget={openTarget}
              onError={onError}
              onNotice={onNotice}
              onFileChanged={markChanged}
              onCursor={onCursor}
              onActivePath={setActivePath}
            />
          </div>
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
                rootPath={rootPath}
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
            onNewSession={runtime.chat.startSession}
            onOpenSession={runtime.chat.openSession}
            onOpenSettings={openSettingsTab}
          />
        </div>
      </div>

      <footer className="dc-status">
        <span>{rootPath === '' ? '未绑定工作区' : baseName(rootPath)}</span>
        <span>行 {cursor.line}，列 {cursor.column}</span>
        <span>{activePath === undefined ? '—' : baseName(activePath)}</span>
        <span className="dc-spacer" />
        {changes.size > 0 && <span className="dc-status-warn">{changes.size} 个文件有未提交修改</span>}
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
