/**
 * Bottom dock: xterm views over the shipping `remote.terminal` attachment
 * protocol (screen snapshot, ordered output, sequenced input commands).
 *
 * The dock mirrors the terminal view of the host editor: a strip of terminal
 * tabs, a terminal picker, and new/split/kill/collapse actions. Every tab owns
 * its own emulator and container element, so opening a second tab or splitting
 * the dock never re-opens an emulator into a fresh element.
 *
 * The emulators, their attachment streams and the tab snapshot live in the
 * Session's `dock` (see `dock.ts`), not in this component: leaving code mode
 * unmounts the workbench, and a shell must outlive that. This module therefore
 * only renders the dock and moves each emulator's element into the visible pane.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { CoderRuntime } from '../services.ts'
import { useStore } from '../store.ts'
import type { TerminalFrame } from '../types.ts'
import { dockFor, type TerminalTab } from './dock.ts'
import { Icon } from '../ui/Icon.tsx'
import { resolveColor, resolveFontFamily, resolveFontSize } from '../ui/tokens.ts'

/** Palette and font taken from the workbench theme, re-read when it changes. */
function terminalAppearance(): {
  theme: { background: string, foreground: string, cursor: string }
  fontFamily: string
  fontSize: number
} {
  // Resolve inside the workbench root: it repaints the panel tokens for its own
  // dark palette, and the terminal has to match the panel, not the host page.
  const scope = document.querySelector<HTMLElement>('.dc-root')
  return {
    theme: {
      background: resolveColor('--dsw-alias-bg-layer-1', '#0f1115', scope),
      foreground: resolveColor('--dsw-alias-label-primary', '#e6e9ef', scope),
      cursor: resolveColor('--dsw-alias-state-business-primary', '#4d6bfe', scope),
    },
    // The host's sidebar terminal stack and size setting, so both terminals
    // read alike.
    fontFamily: resolveFontFamily('--dsh-font-family-terminal', 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'),
    fontSize: resolveFontSize('--dsh-terminal-font-size', 13),
  }
}

/** Props of the terminal dock. */
export interface TerminalPaneProps {
  readonly runtime: CoderRuntime
  readonly sessionId: string
  /**
   * Workspace root the workbench shows, empty until it is resolved. The dock is
   * keyed by it — not by the Session — so a new chat in the same folder reuses
   * the shells instead of starting a fresh one.
   */
  readonly rootPath: string
  readonly height: number
  /**
   * Folder the next tab should start in. The nonce makes every request distinct,
   * so asking twice for the same folder still opens a second tab.
   */
  readonly cwd?: { readonly dir: string, readonly nonce: number } | undefined
  onError(message: string): void
  onClose(): void
}

/** Quote a folder for the shell's `cd`; POSIX and PowerShell both accept this. */
function quoteDir(dir: string): string {
  return `"${dir.replace(/(["$`\\])/g, '\\$1')}"`
}

/** Whether a Remote call succeeded, throwing its message otherwise. */
async function unwrap<T>(result: Promise<{ ok: boolean, value?: T, error?: { message: string } }>): Promise<T> {
  const value = await result
  if (!value.ok) throw new Error(value.error?.message ?? 'Terminal call failed')
  return value.value as T
}

/** Terminal dock component. */
export function TerminalPane({ runtime, sessionId, rootPath, height, cwd, onError, onClose }: TerminalPaneProps) {
  // The dock, its emulators and its tab order outlive this component and belong
  // to the workspace, not the chat: leaving code mode, or opening another chat in
  // the same folder, must not start a second shell.
  const dock = dockFor(sessionId, rootPath)
  const { tabs, active, split } = useStore(dock.store)
  const [menuOpen, setMenuOpen] = useState(false)
  const live = dock.live
  const mainHost = useRef<HTMLDivElement | null>(null)
  const splitHost = useRef<HTMLDivElement | null>(null)
  const panes = useRef<HTMLDivElement | null>(null)
  const tools = useRef<HTMLSpanElement | null>(null)

  /** Focus one terminal once its container is laid out. */
  const focusTerm = useCallback((key: string) => {
    requestAnimationFrame(() => {
      const tab = live.get(key)
      if (tab !== undefined && !tab.disposed && tab.opened && tab.host.isConnected) tab.term.focus()
    })
  }, [live])

  /** Drop a tab locally, without telling the Host about it. */
  const forgetTab = useCallback((tab: TerminalTab) => {
    if (tab.disposed) return
    tab.disposed = true
    void tab.handle?.dispose()
    tab.term.dispose()
    dock.forget(tab.key)
  }, [dock])

  const attachTab = useCallback(async (dir?: string, asSplit = false) => {
    // The Session that asks for the shell owns it on the Host; a shared dock may
    // later show tabs of several Sessions, each keeping its own id.
    const owner = sessionId
    const id = `coder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const appearance = terminalAppearance()
    const term = new Terminal({
      fontSize: appearance.fontSize,
      fontFamily: appearance.fontFamily,
      cursorBlink: true,
      scrollback: 2000,
      theme: appearance.theme,
      allowProposedApi: true,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    const host = document.createElement('div')
    host.className = 'dc-term-xterm'
    dock.counter += 1
    const title = `终端 ${dock.counter}`
    const tab: TerminalTab = { key: id, remoteId: id, sessionId: owner, term, fit, host, opened: false, title, sequence: 0, disposed: false, pendingCwd: dir }
    dock.add(tab, asSplit)
    setMenuOpen(false)

    try {
      const environment = await unwrap(runtime.remote.terminal.environment(owner))
      const created = await unwrap(runtime.remote.terminal.create(owner, {
        id,
        cols: Math.min(environment.maxCols, 100),
        rows: Math.min(environment.maxRows, 26),
      }))
      if (tab.disposed) {
        // The tab was closed while the shell was starting; do not leak it on
        // the Host side.
        void runtime.remote.terminal.close(owner, created.id).catch(() => undefined)
        return
      }
      const handle = runtime.remote.terminal.attach(owner, created.id)
      tab.handle = handle
      term.onData((data) => {
        tab.sequence += 1
        handle.send({ type: 'write', sequence: tab.sequence, data, typed: true })
      })
      term.onResize(({ cols, rows }) => {
        tab.sequence += 1
        handle.send({ type: 'resize', sequence: tab.sequence, cols, rows })
      })
      void (async () => {
        try {
          for await (const frame of handle) {
            if (tab.disposed) break
            applyFrame(tab, frame)
            // The shell announces itself with its first snapshot; only then has
            // it started reading input, so the `cd` lands in the shell itself.
            if (frame.type === 'snapshot' && tab.pendingCwd !== undefined) {
              const folder = tab.pendingCwd
              tab.pendingCwd = undefined
              tab.sequence += 1
              handle.send({ type: 'write', sequence: tab.sequence, data: `cd ${quoteDir(folder)}\r` })
            }
            if (frame.type === 'snapshot' || frame.type === 'state') {
              const title = frame.info.title
              if (title !== '') dock.retitle(tab.key, title)
            }
          }
        } catch (error) {
          if (!tab.disposed) onError(error instanceof Error ? error.message : String(error))
        }
      })()
      // The container may have been laid out before the shell existed; size it
      // now that there is something to fit, which also pushes the first resize.
      requestAnimationFrame(() => {
        if (!tab.disposed && tab.host.isConnected) tab.fit.fit()
      })
      focusTerm(id)
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error))
      // A terminal that never started must not leave an empty tab behind.
      forgetTab(tab)
      void runtime.remote.terminal.close(owner, id).catch(() => undefined)
    }
  }, [focusTerm, forgetTab, onError, runtime, sessionId])

  const closeTab = useCallback((key: string) => {
    const tab = live.get(key)
    if (tab !== undefined) {
      tab.disposed = true
      void tab.handle?.dispose()
      // Close through the Session that opened the shell: another chat may be
      // showing this shared dock now.
      void runtime.remote.terminal.close(tab.sessionId, tab.remoteId).catch(() => undefined)
      tab.term.dispose()
    }
    dock.forget(key)
  }, [dock, live, runtime])

  /** Show one tab in the left pane, swapping it with the split pane if needed. */
  const selectTab = useCallback((key: string) => {
    setMenuOpen(false)
    if (split === key) {
      // Picking the split tab promotes it and gives the right pane back to the
      // terminal that was on the left.
      dock.setSplit(active)
      dock.activate(key)
    } else {
      dock.activate(key)
    }
    focusTerm(key)
  }, [active, dock, focusTerm, split])

  /** Mount one tab's container into a pane and refit it to that pane. */
  const mount = useCallback((key: string | undefined, container: HTMLDivElement | null) => {
    if (container === null) return
    const tab = key === undefined ? undefined : live.get(key)
    if (tab === undefined) {
      container.replaceChildren()
      return
    }
    // Moving the container around is cheaper and safer than re-opening the
    // emulator, but there is nothing to move when it is already in place.
    if (tab.host.parentElement !== container) {
      container.replaceChildren()
      container.appendChild(tab.host)
    }
    // The emulator is rendered once, into its own container; it is only moved
    // between panes afterwards. Opening it here means it is measured while it
    // is attached, so the first fit already has real pixels to work with.
    const reopened = tab.opened
    if (!tab.opened) {
      tab.opened = true
      tab.term.open(tab.host)
    }
    // The pane is laid out on the next frame; fit then, and only once the
    // emulator is actually in the document.
    requestAnimationFrame(() => {
      if (tab.disposed || !tab.host.isConnected) return
      // A dock that came back from another panel moved its element out of the
      // document and back in: the buffer survived, the painted rows did not.
      if (reopened) tab.term.refresh(0, Math.max(0, tab.term.rows - 1))
      tab.fit.fit()
    })
  }, [live])

  useEffect(() => {
    mount(active, mainHost.current)
    mount(split, splitHost.current)
  }, [active, split, tabs.length, mount])

  // Keep `active` pointing at a live tab: closing one promotes its neighbour.
  useEffect(() => {
    if (active !== undefined && tabs.some(tab => tab.key === active)) return
    const next = tabs.at(-1)?.key
    if (next !== active) dock.activate(next)
  }, [tabs, active, dock])

  // A tab can be only one pane at a time.
  useEffect(() => {
    if (split !== undefined && (split === active || !tabs.some(tab => tab.key === split))) dock.setSplit(undefined)
  }, [split, active, tabs, dock])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      const element = tools.current
      if (element !== null && event.target instanceof Node && element.contains(event.target)) return
      setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  // Unmounting only detaches the DOM: the shells stay attached so coming back
  // from the Agent finds the same terminals, with their scrollback, instead of
  // a fresh one. Teardown happens in `disposeDock`, not here.
  useEffect(() => {
    const closeShell = (owner: string, remoteId: string): void => {
      void runtime.remote.terminal.close(owner, remoteId).catch(() => undefined)
    }
    dock.closeShell = closeShell
    return () => {
      if (dock.closeShell === closeShell) dock.closeShell = undefined
    }
  }, [dock, runtime])

  // One terminal is created for the first open of this Session; later tabs are
  // user-driven. The flag lives in the dock, so a panel switch does not add a
  // second shell on the next visit, while a different Session still gets one.
  useEffect(() => {
    if (dock.started) return
    dock.started = true
    void attachTab(cwd?.dir)
  }, [dock]) // eslint-disable-line react-hooks/exhaustive-deps

  // A request made while the dock is already open adds one more tab at that
  // folder; the nonce keeps repeated requests for the same folder distinct.
  const lastNonce = useRef(cwd?.nonce)
  useEffect(() => {
    if (cwd === undefined || cwd.nonce === lastNonce.current) return
    lastNonce.current = cwd.nonce
    void attachTab(cwd.dir)
  }, [cwd, attachTab])

  // Follow the host's light/dark switch (and font preference) while open.
  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
    const observer = new MutationObserver(() => {
      const next = terminalAppearance()
      for (const tab of live.values()) {
        tab.term.options.theme = next.theme
        tab.term.options.fontFamily = next.fontFamily
        tab.term.options.fontSize = next.fontSize
        // Only mounted tabs have an element to measure; the others fit when
        // they are shown again.
        if (tab.host.isConnected) tab.fit.fit()
      }
    })
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] })
    return () => { observer.disconnect() }
  }, [])

  // The dock is resizable and the panes split, so refit whatever is on screen.
  useEffect(() => {
    const element = panes.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        for (const tab of live.values()) {
          if (!tab.disposed && tab.host.isConnected) tab.fit.fit()
        }
      })
    })
    observer.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])

  return (
    <section className="dc-terminal" style={{ height }} aria-label="终端">
      <div className="dc-terminal-head">
        <div className="dc-terminal-tabs" role="tablist" aria-label="终端">
          {tabs.map(tab => (
            <div
              key={tab.key}
              role="tab"
              tabIndex={0}
              aria-selected={tab.key === active}
              className="dc-terminal-tab"
              data-active={tab.key === active}
              title={tab.title}
              onClick={() => selectTab(tab.key)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                selectTab(tab.key)
              }}
            >
              <Icon name="terminal" size={11} />
              <span className="dc-terminal-tab-label">{tab.title}</span>
              <button
                type="button"
                className="dc-terminal-tab-close"
                title="关闭终端"
                aria-label={`关闭 ${tab.title}`}
                onClick={(event) => { event.stopPropagation(); closeTab(tab.key) }}
              >
                <Icon name="close" size={10} />
              </button>
            </div>
          ))}
        </div>
        <span className="dc-term-tools" ref={tools}>
          <button
            type="button"
            className="dc-iconbtn"
            title="新建终端"
            aria-label="新建终端"
            onClick={() => void attachTab()}
          >
            <Icon name="plus" size={13} />
          </button>
          <button
            type="button"
            className="dc-iconbtn"
            title="选择终端"
            aria-label="选择终端"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-active={menuOpen}
            onClick={() => setMenuOpen(value => !value)}
          >
            <Icon name="chevron" size={13} />
          </button>
          <button
            type="button"
            className="dc-iconbtn"
            title={split === undefined ? '拆分终端' : '取消拆分'}
            aria-label={split === undefined ? '拆分终端' : '取消拆分'}
            onClick={() => {
              if (split === undefined) void attachTab(undefined, true)
              else closeTab(split)
            }}
          >
            <Icon name="split" size={13} />
          </button>
          <button
            type="button"
            className="dc-iconbtn"
            title="终止终端"
            aria-label="终止终端"
            onClick={() => { if (active !== undefined) closeTab(active) }}
          >
            <Icon name="trash" size={13} />
          </button>
          {menuOpen && (
            <div className="dc-menu dc-term-menu" role="menu">
              {tabs.length === 0 && <span className="dc-term-menu-empty">没有打开的终端</span>}
              {tabs.map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={tab.key === active}
                  className="dc-menu-item"
                  onClick={() => selectTab(tab.key)}
                >
                  <span className="dc-menu-check">{tab.key === active && <Icon name="check" size={11} />}</span>
                  <span className="dc-term-menu-label">{tab.title}</span>
                </button>
              ))}
            </div>
          )}
        </span>
        <button type="button" className="dc-iconbtn" onClick={onClose} title="收起终端" aria-label="收起终端">
          <Icon name="chevron" size={13} />
        </button>
      </div>
      <div className="dc-terminal-body" ref={panes}>
        <div className="dc-terminal-pane" ref={mainHost} />
        {split !== undefined && <div className="dc-terminal-pane" ref={splitHost} />}
        {tabs.length === 0 && (
          <div className="dc-terminal-empty">
            <span>没有打开的终端</span>
            <button type="button" className="dc-iconbtn" data-primary="true" onClick={() => void attachTab()}>
              新建终端
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

/** Paint one attachment frame into its emulator. */
function applyFrame(tab: TerminalTab, frame: TerminalFrame): void {
  switch (frame.type) {
    case 'snapshot': {
      tab.term.reset()
      tab.term.write(frame.screen)
      break
    }
    case 'output': {
      tab.term.write(frame.data)
      break
    }
    case 'ack': {
      if (frame.refusal !== undefined) tab.term.write(`\r\n\x1b[33m[input refused: ${frame.refusal}]\x1b[0m\r\n`)
      break
    }
    case 'state': {
      break
    }
  }
}
