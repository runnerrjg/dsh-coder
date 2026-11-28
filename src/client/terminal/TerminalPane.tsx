/**
 * Bottom dock: xterm views over the shipping `remote.terminal` attachment
 * protocol (screen snapshot, ordered output, sequenced input commands).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { CoderRuntime } from '../services.ts'
import type { TerminalFrame, TerminalHandle } from '../types.ts'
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

/** One live terminal tab. */
interface TerminalTab {
  readonly key: string
  readonly remoteId: string
  readonly term: Terminal
  readonly fit: FitAddon
  handle?: TerminalHandle
  sequence: number
  disposed: boolean
  /** Folder to `cd` into once the shell announces itself with its snapshot. */
  pendingCwd?: string
}

/** Props of the terminal dock. */
export interface TerminalPaneProps {
  readonly runtime: CoderRuntime
  readonly sessionId: string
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
export function TerminalPane({ runtime, sessionId, height, cwd, onError, onClose }: TerminalPaneProps) {
  const [tabs, setTabs] = useState<readonly { key: string, title: string }[]>([])
  const [active, setActive] = useState<string | undefined>(undefined)
  const live = useRef(new Map<string, TerminalTab>())
  const host = useRef<HTMLDivElement | null>(null)
  const mounted = useRef(true)

  const attachTab = useCallback(async (dir?: string) => {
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
    const tab: TerminalTab = { key: id, remoteId: id, term, fit, sequence: 0, disposed: false, pendingCwd: dir }
    live.current.set(id, tab)
    setTabs(current => [...current, { key: id, title: `终端 ${current.length + 1}` }])
    setActive(id)

    try {
      const environment = await unwrap(runtime.remote.terminal.environment(sessionId))
      const created = await unwrap(runtime.remote.terminal.create(sessionId, {
        id,
        cols: Math.min(environment.maxCols, 100),
        rows: Math.min(environment.maxRows, 26),
      }))
      if (tab.disposed) return
      const handle = runtime.remote.terminal.attach(sessionId, created.id)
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
          }
        } catch (error) {
          if (!tab.disposed) onError(error instanceof Error ? error.message : String(error))
        }
      })()
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error))
    }
  }, [runtime, sessionId, onError])

  const closeTab = useCallback((key: string) => {
    const tab = live.current.get(key)
    if (tab !== undefined) {
      tab.disposed = true
      void tab.handle?.dispose()
      void runtime.remote.terminal.close(sessionId, tab.remoteId).catch(() => undefined)
      tab.term.dispose()
      live.current.delete(key)
    }
    setTabs((current) => {
      const next = current.filter(candidate => candidate.key !== key)
      setActive(next.at(-1)?.key)
      return next
    })
  }, [runtime, sessionId])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const tab of live.current.values()) {
        tab.disposed = true
        void tab.handle?.dispose()
        tab.term.dispose()
      }
      live.current.clear()
    }
  }, [])

  // One terminal is created for the first open; later tabs are user-driven.
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void attachTab(cwd?.dir)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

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
      for (const tab of live.current.values()) {
        tab.term.options.theme = next.theme
        tab.term.options.fontFamily = next.fontFamily
        tab.term.options.fontSize = next.fontSize
        // Only the visible tab is attached to the DOM; the others re-fit when
        // they are opened again.
        if (tab.term.element !== undefined) tab.fit.fit()
      }
    })
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] })
    return () => { observer.disconnect() }
  }, [])

  useEffect(() => {
    if (active === undefined || host.current === null) return
    const tab = live.current.get(active)
    if (tab === undefined) return
    host.current.replaceChildren()
    tab.term.open(host.current)
    tab.fit.fit()
  }, [active, tabs.length])

  return (
    <section className="dc-terminal" style={{ height }} aria-label="终端">
      <div className="dc-terminal-head">
        {tabs.map(tab => (
          <button
            key={tab.key}
            type="button"
            className="dc-iconbtn"
            data-active={tab.key === active}
            onClick={() => setActive(tab.key)}
          >
            {tab.title}
          </button>
        ))}
        <span className="dc-spacer" />
        <button type="button" className="dc-iconbtn" onClick={() => void attachTab()} title="新建终端" aria-label="新建终端">
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="dc-iconbtn"
          onClick={() => { if (active !== undefined) closeTab(active) }}
          title="关闭终端"
          aria-label="关闭终端"
        >
          <Icon name="trash" />
        </button>
        <button type="button" className="dc-iconbtn" onClick={onClose} title="收起终端" aria-label="收起终端">
          <Icon name="chevron" />
        </button>
      </div>
      <div className="dc-terminal-body" ref={host} />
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
