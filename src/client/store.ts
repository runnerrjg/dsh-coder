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

/** Prefix of an editor scope keyed by a Session because its workspace is unknown. */
const SESSION_SCOPE = 'session:'

/** Editor scope adopted by each Session, so a revisit finds the same column. */
const scopes = new Map<string, string>()

/**
 * Storage scope of one Session's editor column.
 *
 * Tabs belong to the workspace, not to the conversation: opening a file in one
 * chat and starting another in the same folder keeps the editor as it was. A
 * Session whose workspace is not resolved yet gets a key of its own, and hands
 * its state over to the workspace once the root arrives.
 * @param sessionId - Session the column is shown for.
 * @param root - workspace root, empty while unknown.
 * @returns the key every editor store is addressed by.
 */
export function editorScopeOf(sessionId: string, root: string): string {
  const known = scopes.get(sessionId)
  if (known !== undefined) {
    if (root === '' || known === root) return known
    // A root that arrived after the column opened: a placeholder hands its tabs
    // to the workspace; a column of another workspace is replaced outright, so
    // that workspace keeps its own tabs.
    if (known.startsWith(SESSION_SCOPE)) promoteScope(known, root)
    scopes.set(sessionId, root)
    return root
  }
  const scope = root === '' ? `${SESSION_SCOPE}${sessionId}` : root
  scopes.set(sessionId, scope)
  return scope
}

/** One tab store per workspace scope, created on demand and kept for the page. */
const tabStores = new Map<string, Store<TabState>>()

/**
 * Tab preference store of one editor scope.
 * @param scope - key from {@link editorScopeOf}.
 * @returns the store, created on first use.
 */
export function tabsOf(scope: string): Store<TabState> {
  const existing = tabStores.get(scope)
  if (existing !== undefined) return existing
  const store = createStore<TabState>({ paths: [], active: undefined }, `dsh-coder.tabs.v1.${scope}`)
  tabStores.set(scope, store)
  return store
}

/** How one workspace path differs from the version baseline it started from. */
export type FileChangeKind = 'added' | 'modified' | 'deleted'

/** One scope's SCM decorations; in memory only, since it mirrors the disk. */
const changeStores = new Map<string, Store<ReadonlyMap<string, FileChangeKind>>>()

/**
 * Change map of one editor scope.
 *
 * The workbench colors a file the way VS Code does: green for a path the
 * baseline never had, yellow for one it had and something rewrote, red for one
 * it had and something removed. A workspace with no Git history has no
 * baseline at all, so every file it holds counts as added.
 * @param scope - key from {@link editorScopeOf}.
 * @returns the store, created on first use.
 */
export function changesOf(scope: string): Store<ReadonlyMap<string, FileChangeKind>> {
  const existing = changeStores.get(scope)
  if (existing !== undefined) return existing
  const store = createStore<ReadonlyMap<string, FileChangeKind>>(new Map())
  changeStores.set(scope, store)
  return store
}

/**
 * Fold one path's change into a scope's map.
 * @param scope - key from {@link editorScopeOf}.
 * @param path - workspace-relative path.
 * @param kind - decoration the path carries.
 */
export function markChanged(scope: string, path: string, kind: FileChangeKind): void {
  const store = changesOf(scope)
  const current = store.getSnapshot()
  if (current.get(path) === kind) return
  // Saving a file the baseline never had does not commit it: VS Code keeps an
  // untracked file untracked after a save, and so does this decoration.
  if (current.get(path) === 'added' && kind === 'modified') return
  const next = new Map(current)
  next.set(path, kind)
  store.set(next)
}

/**
 * Replace a scope's change map wholesale, keeping the previous object when the
 * new one says the same thing so subscribers do not re-render for nothing.
 * @param scope - key from {@link editorScopeOf}.
 * @param next - the map the workspace's latest scan produced.
 */
export function setChanges(scope: string, next: ReadonlyMap<string, FileChangeKind>): void {
  const store = changesOf(scope)
  const current = store.getSnapshot()
  if (current.size === next.size) {
    let same = true
    for (const [path, kind] of next) {
      if (current.get(path) !== kind) {
        same = false
        break
      }
    }
    if (same) return
  }
  store.set(next)
}

/** Drop every decoration of a scope, after the user accepted the changes. */
export function clearChanges(scope: string): void {
  changesOf(scope).set(new Map())
}

/** Line counts the Host measured around the agent's writes. */
export interface ChangeLineCounts {
  readonly before?: number
  readonly after?: number
}

/** Per-scope line counts; a project without Git has no other source for them. */
const lineCountStores = new Map<string, Store<ReadonlyMap<string, ChangeLineCounts>>>()

/**
 * Line counts of one editor scope.
 * @param scope - key from {@link editorScopeOf}.
 * @returns the store, created on first use.
 */
export function lineCountsOf(scope: string): Store<ReadonlyMap<string, ChangeLineCounts>> {
  const existing = lineCountStores.get(scope)
  if (existing !== undefined) return existing
  const store = createStore<ReadonlyMap<string, ChangeLineCounts>>(new Map())
  lineCountStores.set(scope, store)
  return store
}

/**
 * Replace a scope's line counts, keeping the previous map when it says the
 * same thing so the change list does not re-render for nothing.
 * @param scope - key from {@link editorScopeOf}.
 * @param next - counts from the Host's agent-change record.
 */
export function setLineCounts(scope: string, next: ReadonlyMap<string, ChangeLineCounts>): void {
  const store = lineCountsOf(scope)
  const current = store.getSnapshot()
  if (current.size === next.size) {
    let same = true
    for (const [path, count] of next) {
      const before = current.get(path)
      if (before?.before !== count.before || before?.after !== count.after) {
        same = false
        break
      }
    }
    if (same) return
  }
  store.set(next)
}

/** Paths the user accepted from the change list; hidden until they change again. */
const dismissedStores = new Map<string, Store<ReadonlySet<string>>>()

/**
 * Accepted paths of one editor scope.
 * @param scope - key from {@link editorScopeOf}.
 * @returns the store, created on first use.
 */
export function dismissedOf(scope: string): Store<ReadonlySet<string>> {
  const existing = dismissedStores.get(scope)
  if (existing !== undefined) return existing
  const store = createStore<ReadonlySet<string>>(new Set())
  dismissedStores.set(scope, store)
  return store
}

/**
 * Stop listing the given paths as changes.
 * @param scope - key from {@link editorScopeOf}.
 * @param paths - workspace-relative paths the user accepted.
 */
export function dismissChanges(scope: string, paths: readonly string[]): void {
  if (paths.length === 0) return
  const store = dismissedOf(scope)
  const next = new Set(store.getSnapshot())
  for (const path of paths) next.add(path)
  store.set(next)
}

/**
 * Put one path back on the change list, because something wrote it again.
 * @param scope - key from {@link editorScopeOf}.
 * @param path - workspace-relative path.
 */
export function undismissPath(scope: string, path: string): void {
  const store = dismissedOf(scope)
  const current = store.getSnapshot()
  if (!current.has(path)) return
  const next = new Set(current)
  next.delete(path)
  store.set(next)
}

/** Forget every acceptance of a scope, so a revert shows the files again. */
export function clearDismissed(scope: string): void {
  dismissedOf(scope).set(new Set())
}

/** Checkpoints accepted in one scope: the counter the change list's header shows. */
const checkpointStores = new Map<string, Store<number>>()

/**
 * Checkpoint counter of one editor scope.
 * @param scope - key from {@link editorScopeOf}.
 * @returns the store, created on first use.
 */
export function checkpointsOf(scope: string): Store<number> {
  const existing = checkpointStores.get(scope)
  if (existing !== undefined) return existing
  const store = createStore<number>(0)
  checkpointStores.set(scope, store)
  return store
}

/**
 * Count one more accepted checkpoint.
 * @param scope - key from {@link editorScopeOf}.
 */
export function acceptCheckpoint(scope: string): void {
  const store = checkpointsOf(scope)
  store.set(store.getSnapshot() + 1)
}

/** One scope's unsaved paths; in memory only, since it mirrors live buffers. */
const dirtyStores = new Map<string, Store<ReadonlySet<string>>>()

/**
 * Dirty-file store of one editor scope.
 * @param scope - key from {@link editorScopeOf}.
 * @returns the store, created on first use.
 */
export function dirtyTabsOf(scope: string): Store<ReadonlySet<string>> {
  const existing = dirtyStores.get(scope)
  if (existing !== undefined) return existing
  const store = createStore<ReadonlySet<string>>(new Set())
  dirtyStores.set(scope, store)
  return store
}

/**
 * Hand one placeholder scope's editor state to its workspace key.
 *
 * A placeholder exists only while the root is unknown, so its state is what was
 * opened in that window; the workspace keeps it unless it already has tabs of
 * its own.
 * @param from - placeholder key (`session:<id>`).
 * @param to - workspace root that just resolved.
 */
function promoteScope(from: string, to: string): void {
  const tabs = tabStores.get(from)
  if (tabs !== undefined) {
    tabStores.delete(from)
    const target = tabsOf(to)
    if (target.getSnapshot().paths.length === 0) target.set(tabs.getSnapshot())
    globalThis.localStorage?.removeItem(`dsh-coder.tabs.v1.${from}`)
  }
  const dirty = dirtyStores.get(from)
  if (dirty !== undefined) {
    dirtyStores.delete(from)
    const target = dirtyTabsOf(to)
    if (target.getSnapshot().size === 0) target.set(dirty.getSnapshot())
  }
  const changes = changeStores.get(from)
  if (changes !== undefined) {
    changeStores.delete(from)
    const target = changesOf(to)
    if (target.getSnapshot().size === 0) target.set(changes.getSnapshot())
  }
  const dismissed = dismissedStores.get(from)
  if (dismissed !== undefined) {
    dismissedStores.delete(from)
    const target = dismissedOf(to)
    if (target.getSnapshot().size === 0) target.set(dismissed.getSnapshot())
  }
  const checkpoints = checkpointStores.get(from)
  if (checkpoints !== undefined) {
    checkpointStores.delete(from)
    const target = checkpointsOf(to)
    if (target.getSnapshot() === 0) target.set(checkpoints.getSnapshot())
  }
  const counts = lineCountStores.get(from)
  if (counts !== undefined) {
    lineCountStores.delete(from)
    const target = lineCountsOf(to)
    if (target.getSnapshot().size === 0) target.set(counts.getSnapshot())
  }
  const bridge = bridgeStores.get(from)
  if (bridge !== undefined) {
    bridgeStores.delete(from)
    if (bridgeStores.get(to) === undefined) bridgeStores.set(to, bridge)
  }
}

/** Editor-side operations the Open Editors section can request. */
export interface EditorBridge {
  /** Show a tab, loading it when its buffer is not in memory yet. */
  open(path: string): void
  /** Close one tab and drop its buffer. */
  close(path: string): void
  /** Close every tab of the workspace. */
  closeAll(): void
}

/** Live editor faces, one store per editor scope so late mounts wake subscribers. */
const bridgeStores = new Map<string, Store<EditorBridge | undefined>>()

/** Shared store of one scope's editor face. */
function bridgeStoreOf(scope: string): Store<EditorBridge | undefined> {
  const existing = bridgeStores.get(scope)
  if (existing !== undefined) return existing
  const store = createStore<EditorBridge | undefined>(undefined)
  bridgeStores.set(scope, store)
  return store
}

/**
 * Publish the mounted editor column of one workspace scope.
 * @param scope - key from {@link editorScopeOf}.
 * @param bridge - the operations Open Editors may request.
 * @returns a disposer that only removes this bridge.
 */
export function provideEditorBridge(scope: string, bridge: EditorBridge): () => void {
  const store = bridgeStoreOf(scope)
  store.set(bridge)
  return () => {
    if (store.getSnapshot() === bridge) store.set(undefined)
  }
}

/**
 * Subscribe to the mounted editor column of one workspace scope.
 * @param scope - key from {@link editorScopeOf}.
 * @returns a store that is undefined while no editor is mounted.
 */
export function editorBridgeOf(scope: string): Store<EditorBridge | undefined> {
  return bridgeStoreOf(scope)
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
/** Pages of the Coder Settings surface, in navigation order. */
export type SettingsTab = 'mcp' | 'skills' | 'rules' | 'market' | 'manage'

/** Last tab the user looked at; the dialog opens where they left off. */
export const settingsTabStore = createStore<SettingsTab>('mcp', 'dsh-coder.settings.tab.v1')

/**
 * Pseudo-path the editor column opens the Coder Settings as a tab.
 *
 * The scheme keeps it apart from any workspace file, so the tab strip, the
 * close button and the per-workspace tab persistence treat it like a document
 * while the editor area renders the settings surface in its place.
 */
export const SETTINGS_TAB = 'dsh-coder:settings'
