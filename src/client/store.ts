/**
 * Small observable stores for the workbench's view state. Layout and tab
 * preferences live in localStorage so reloading keeps the workbench shape;
 * file contents stay in Monaco models and never enter persistence.
 */
import { useSyncExternalStore } from 'react'

/** Observable store contract used by the workbench components. */
export interface Store<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
  set(next: T | ((current: T) => T)): void
}

/** Build one store, optionally persisting every change under `key`. */
export function createStore<T>(initial: T, key?: string): Store<T> {
  let current = initial
  let version = 0
  const listeners = new Set<() => void>()
  if (key !== undefined) {
    const saved = readSaved<T>(key)
    if (saved !== undefined) current = saved
  }
  const publish = (next: T): void => {
    current = next
    version += 1
    if (key !== undefined) writeSaved(key, next)
    for (const listener of listeners) listener()
  }
  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      const value = typeof next === 'function' ? (next as (value: T) => T)(current) : next
      if (Object.is(value, current)) return
      publish(value)
    },
  }
}

/** Read one persisted value, ignoring anything unreadable. */
function readSaved<T>(key: string): T | undefined {
  try {
    const raw = globalThis.localStorage?.getItem(key)
    return raw === null || raw === undefined ? undefined : JSON.parse(raw) as T
  } catch (error) {
    console.error('[dsh-coder] could not read saved state:', error)
    return undefined
  }
}

/** Persist one value; quota failures leave the live state usable. */
function writeSaved(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value))
  } catch (error) {
    console.error('[dsh-coder] could not persist state:', error)
  }
}

/** Column widths and panel visibility of the workbench. */
export interface LayoutState {
  readonly explorerWidth: number
  readonly chatWidth: number
  readonly terminalHeight: number
  readonly explorerOpen: boolean
  readonly terminalOpen: boolean
}

/** Default geometry close to the reference IDE screenshot. */
export const LAYOUT_DEFAULTS: LayoutState = {
  explorerWidth: 264,
  chatWidth: 420,
  terminalHeight: 220,
  explorerOpen: true,
  terminalOpen: false,
}

/** One open editor tab. */
export interface TabState {
  readonly paths: readonly string[]
  readonly active?: string | undefined
}

/** Subscribe one component to one store. */
export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(
    listener => store.subscribe(listener),
    () => store.getSnapshot(),
    () => store.getSnapshot(),
  )
}

/** Layout store shared by every Session; geometry is a product preference. */
export const layoutStore = createStore<LayoutState>(LAYOUT_DEFAULTS, 'dsh-coder.layout.v1')

/** One tab store per Session, created on demand and kept for the page lifetime. */
const tabStores = new Map<string, Store<TabState>>()

/**
 * Tab preference store for one Session.
 * @param sessionId - Session whose tabs are remembered.
 * @returns the store, created on first use.
 */
export function tabsOf(sessionId: string): Store<TabState> {
  const existing = tabStores.get(sessionId)
  if (existing !== undefined) return existing
  const store = createStore<TabState>({ paths: [], active: undefined }, `dsh-coder.tabs.v1.${sessionId}`)
  tabStores.set(sessionId, store)
  return store
}

/** One Session's unsaved paths; in memory only, since it mirrors live buffers. */
const dirtyStores = new Map<string, Store<ReadonlySet<string>>>()

/**
 * Dirty-file store for one Session.
 * @param sessionId - Session whose buffers are being edited.
 * @returns the store, created on first use.
 */
export function dirtyTabsOf(sessionId: string): Store<ReadonlySet<string>> {
  const existing = dirtyStores.get(sessionId)
  if (existing !== undefined) return existing
  const store = createStore<ReadonlySet<string>>(new Set())
  dirtyStores.set(sessionId, store)
  return store
}

/** Editor-side operations the Open Editors section can request. */
export interface EditorBridge {
  /** Show a tab, loading it when its buffer is not in memory yet. */
  open(path: string): void
  /** Close one tab and drop its buffer. */
  close(path: string): void
  /** Close every tab of the Session. */
  closeAll(): void
}

/** Live editor faces, one store per Session so late mounts wake subscribers. */
const bridgeStores = new Map<string, Store<EditorBridge | undefined>>()

/** Shared store of one Session's editor face. */
function bridgeStoreOf(sessionId: string): Store<EditorBridge | undefined> {
  const existing = bridgeStores.get(sessionId)
  if (existing !== undefined) return existing
  const store = createStore<EditorBridge | undefined>(undefined)
  bridgeStores.set(sessionId, store)
  return store
}

/**
 * Publish the mounted editor column for one Session.
 * @param sessionId - Session whose editor is mounted.
 * @param bridge - the operations Open Editors may request.
 * @returns a disposer that only removes this bridge.
 */
export function provideEditorBridge(sessionId: string, bridge: EditorBridge): () => void {
  const store = bridgeStoreOf(sessionId)
  store.set(bridge)
  return () => {
    if (store.getSnapshot() === bridge) store.set(undefined)
  }
}

/**
 * Subscribe to the mounted editor column of one Session.
 * @param sessionId - Session to look up.
 * @returns a store that is undefined while no editor is mounted.
 */
export function editorBridgeOf(sessionId: string): Store<EditorBridge | undefined> {
  return bridgeStoreOf(sessionId)
}

/** How the mounted workbench opens one transcript file link, by Session. */
const transcriptOpeners = new Map<string, (path: string) => void>()

/**
 * Publish the mounted workbench as the target of this Session's file links.
 * @param sessionId - Session the workbench is showing.
 * @param open - receives the path the transcript resolved, absolute or
 * workspace-relative.
 * @returns a disposer that only removes this opener.
 */
export function provideTranscriptOpener(sessionId: string, open: (path: string) => void): () => void {
  transcriptOpeners.set(sessionId, open)
  return () => {
    if (transcriptOpeners.get(sessionId) === open) transcriptOpeners.delete(sessionId)
  }
}

/**
 * Opener of one Session's transcript links.
 * @param sessionId - Session to look up.
 * @returns the mounted workbench's opener, or undefined while it is away.
 */
export function transcriptOpenerOf(sessionId: string): ((path: string) => void) | undefined {
  return transcriptOpeners.get(sessionId)
}

/** Working-directory-relative label of one path. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts.at(-1) ?? path
}

/** Directory part of one path. */
export function dirName(path: string): string {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return index <= 0 ? '' : path.slice(0, index)
}

/** Language id Monaco should use for one path. */
export function languageOf(path: string): string {
  const name = baseName(path).toLowerCase()
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  switch (extension) {
    case 'ts': case 'mts': case 'cts': return 'typescript'
    case 'tsx': return 'typescript'
    case 'js': case 'mjs': case 'cjs': case 'jsx': return 'javascript'
    case 'json': case 'jsonc': return 'json'
    case 'md': case 'mdx': return 'markdown'
    case 'css': return 'css'
    case 'scss': return 'scss'
    case 'less': return 'less'
    case 'html': case 'htm': return 'html'
    case 'py': return 'python'
    case 'rs': return 'rust'
    case 'go': return 'go'
    case 'java': return 'java'
    case 'c': case 'h': return 'c'
    case 'cpp': case 'cc': case 'hpp': return 'cpp'
    case 'cs': return 'csharp'
    case 'rb': return 'ruby'
    case 'php': return 'php'
    case 'sh': case 'bash': case 'zsh': return 'shell'
    case 'yml': case 'yaml': return 'yaml'
    case 'toml': return 'ini'
    case 'sql': return 'sql'
    case 'swift': return 'swift'
    case 'kt': return 'kotlin'
    case 'dockerfile': return 'dockerfile'
    default: return 'plaintext'
  }
}
