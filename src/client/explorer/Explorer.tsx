/**
 * Workspace explorer shaped after VS Code's Explorer view:
 *
 * - a title bar carrying the view actions (new file, new folder, refresh,
 *   collapse all, more) instead of a bottom button strip;
 * - an "Open Editors" section above the tree;
 * - a root-folder row that folds the whole tree;
 * - list rows with indent guides, a 16px twistie, type-colored file glyphs and
 *   a whole-row selection;
 * - type-to-filter: focus the tree and type to filter by name, matched runs are
 *   highlighted, ancestor directories stay visible and carry a match count,
 *   Escape clears the filter.
 *
 * Editing affordances that already existed (context menu, inline rename,
 * delete, copy/cut/paste) are kept; the tree still loads lazily and watches
 * only expanded directories.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CoderRuntime } from '../services.ts'
import { CoderError } from '../services.ts'
import type { DirectoryEntry } from '../types.ts'
import { entryType } from '../types.ts'
import { changesOf, editorScopeOf, undismissPath, useStore } from '../store.ts'
import type { FileChangeKind } from '../store.ts'
import { requestChangeSync } from '../panel/changeSync.ts'
import { FileIcon } from '../ui/FileIcon.tsx'
import { Icon } from '../ui/Icon.tsx'
import { OpenEditors } from './OpenEditors.tsx'

/** Props of the explorer column. */
export interface ExplorerProps {
  readonly runtime: CoderRuntime
  readonly sessionId: string
  readonly rootPath: string
  readonly selectedPath?: string | undefined
  /** Fold into the 48px icon rail, revealing the full tree on hover. */
  readonly narrow?: boolean
  onOpen(path: string): void
  /** Open the terminal dock on a workspace directory; absent without the dock. */
  onOpenTerminal?(path: string): void
  onError(message: string): void
}

/** VCS metadata never appears in the tree, with or without hidden files. */
const VCS_NAMES = new Set(['.git', '.svn', '.hg', '.bzr', '.jj', '.sl'])

/** Status letter at a row's trailing edge, the way VS Code marks a change. */
const CHANGE_LETTER: Record<FileChangeKind, string> = { added: 'A', modified: 'M', deleted: 'D' }

/** Tooltip of one decoration. */
const CHANGE_LABEL: Record<FileChangeKind, string> = {
  added: '新增（未提交）',
  modified: '已修改（未提交）',
  deleted: '已删除（未提交）',
}

/** Join one directory-relative listing result with a child name. */
function childPath(directory: string, name: string): string {
  return directory === '' || directory === '.' ? name : `${directory}/${name}`
}

/** Parent directory of a path. '.' means the root. */
function parentOf(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx <= 0 ? '.' : path.slice(0, idx)
}

/** Base name of a path. */
function baseName(path: string): string {
  return path.split('/').at(-1) ?? path
}

/** Workspace-relative form of one absolute path, when it stays inside the root. */
function relativePath(root: string, absolute: string): string | undefined {
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const target = absolute.replace(/\\/g, '/')
  if (base === '' || !target.startsWith(`${base}/`)) return undefined
  return target.slice(base.length + 1)
}

/** Whether one listed child is presentable under the current hidden switch. */
function showEntry(entry: DirectoryEntry, includeHidden: boolean): boolean {
  if (VCS_NAMES.has(entry.name)) return false
  return includeHidden || !entry.name.startsWith('.')
}

/** One rendered row of the tree. */
interface Row {
  readonly path: string
  readonly name: string
  readonly kind: 'file' | 'directory'
  readonly depth: number
  readonly expanded: boolean
  /** Matched the filter itself, so its name is highlighted. */
  readonly hit: boolean
  /** Matched descendants, shown as a count badge on a directory. */
  readonly badge?: number
}

/** Clipboard state: paths + operation. */
interface Clipboard {
  readonly paths: readonly string[]
  readonly op: 'copy' | 'cut'
}

/** Context menu position and target paths. */
interface ContextMenuState {
  readonly x: number
  readonly y: number
  readonly paths: readonly string[]
}

/** Rename state. */
interface RenameState {
  readonly path: string
  readonly draft: string
}

/** Matched run of a label, marked the way the list renderer highlights hits. */
function Highlight({ text, needle }: { text: string; needle: string }) {
  if (needle === '') return <>{text}</>
  const index = text.toLowerCase().indexOf(needle)
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark className="dc-hit">{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  )
}

/** Explorer column component. */
export function Explorer({
  runtime, sessionId, rootPath, selectedPath, narrow = false, onOpen, onOpenTerminal, onError,
}: ExplorerProps) {
  // Decorations live in the workspace scope, so the tab strip and the Open
  // Editors section read the same map.
  const scope = editorScopeOf(sessionId, rootPath)
  const changes = useStore(changesOf(scope))
  const [listing, setListing] = useState<Record<string, readonly DirectoryEntry[]>>({})
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [rootOpen, setRootOpen] = useState(true)
  const [cursor, setCursor] = useState<string | undefined>(selectedPath)
  const [filter, setFilter] = useState('')
  const [includeHidden, setIncludeHidden] = useState(false)
  // The tree is the primary surface; the open-editor list is opt-in, like the
  // view option of the product's explorer.
  const [showOpenEditors, setShowOpenEditors] = useState(false)
  const [form, setForm] = useState<'file' | 'directory' | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  // Editing affordances kept from the previous explorer.
  const [clipboard, setClipboard] = useState<Clipboard | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [renaming, setRenaming] = useState<RenameState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<readonly string[] | null>(null)
  const [busy, setBusy] = useState(false)
  // The Host answers once whether it can hand paths to the native desktop.
  const [canReveal, setCanReveal] = useState(false)

  const watchers = useRef(new Map<string, () => void>())
  const explorerRef = useRef<HTMLElement>(null)
  const treeRef = useRef<HTMLDivElement | null>(null)
  const needle = filter.trim().toLowerCase()
  const rootName = rootPath.split(/[/\\]/).filter(Boolean).at(-1) ?? '工作区'

  // ───── Core data loading ─────

  const load = useCallback(async (path: string) => {
    try {
      const result = await runtime.files.list(sessionId, path)
      setListing(current => ({ ...current, [path]: result.entries }))
      // A watched folder changed: refresh the shared decorations now instead of
      // waiting for the workbench's next poll.
      requestChangeSync(scope)
    } catch (error) {
      onError(error instanceof CoderError ? error.message : String(error))
    }
  }, [runtime, sessionId, onError, scope])

  const watch = useCallback((path: string) => {
    if (watchers.current.has(path)) return
    const dispose = runtime.files.watch(sessionId, path, (frame) => {
      // A file that changes again belongs back on the change list, even if the
      // user had already accepted its previous state.
      if (frame.kind === 'change') {
        const changed = relativePath(rootPath, frame.change.absolutePath)
        if (changed !== undefined) undismissPath(scope, changed)
      }
      void load(path)
    })
    watchers.current.set(path, dispose)
  }, [runtime, sessionId, load, rootPath, scope])

  /** Drop the watchers of one directory and everything below it. */
  const unwatchTree = useCallback((path: string) => {
    for (const [key, dispose] of watchers.current) {
      if (key !== path && !key.startsWith(`${path}/`)) continue
      dispose()
      watchers.current.delete(key)
    }
  }, [])

  useEffect(() => {
    void load('.')
    watch('.')
    const active = watchers.current
    return () => {
      for (const dispose of active.values()) dispose()
      active.clear()
    }
  }, [load, watch])

  // The agent's writes land through the Host's file tools, which the workspace
  // watcher does not report, so a created or removed file would stay invisible
  // until something else refreshed the folder. The change set is polled anyway:
  // reload the folders it touched whenever its paths move.
  const seenChanges = useRef(changes)
  useEffect(() => {
    const previous = seenChanges.current
    if (previous === changes) return
    seenChanges.current = changes
    const dirs = new Set<string>()
    for (const [path, kind] of changes) {
      if (previous.get(path) !== kind) dirs.add(parentOf(path))
    }
    for (const path of previous.keys()) {
      if (!changes.has(path)) dirs.add(parentOf(path))
    }
    for (const dir of dirs) {
      // Only folders the user has actually opened are mounted to reload.
      if (listing[dir] !== undefined) void load(dir)
    }
  }, [changes, listing, load])

  // The editor's active tab also selects its row, and a row click selects in
  // the tree even when it does not open an editor (directories). A file opened
  // from somewhere else — a conversation link, a breadcrumb — is revealed the
  // way the product's explorer auto-reveals the active editor: its ancestors
  // open and their listings load so the row is actually on screen.
  useEffect(() => {
    if (selectedPath === undefined) return
    setCursor(selectedPath)
    const segments = selectedPath.split('/').filter(Boolean)
    const dirs = segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join('/'))
    if (dirs.length === 0) return
    setRootOpen(true)
    setExpanded((current) => {
      if (dirs.every(dir => current.has(dir))) return current
      const next = new Set(current)
      for (const dir of dirs) next.add(dir)
      return next
    })
    for (const dir of dirs) {
      void load(dir)
      watch(dir)
    }
  }, [selectedPath, load, watch])

  // ───── Tree expansion ─────

  const toggle = useCallback((path: string) => {
    if (expanded.has(path)) {
      setExpanded((current) => {
        const next = new Set(current)
        next.delete(path)
        return next
      })
      // A folded directory stops watching, so a large tree never keeps every
      // expanded branch subscribed.
      unwatchTree(path)
      return
    }
    setExpanded(current => new Set(current).add(path))
    if (listing[path] === undefined) void load(path)
    watch(path)
  }, [expanded, listing, load, watch, unwatchTree])

  const rows = useMemo(() => {
    if (needle !== '') {
      // Filter mode walks every loaded directory so matches below a collapsed
      // folder still surface, and keeps the ancestors that lead to them.
      const visit = (directory: string, depth: number): { rows: Row[]; hits: number } => {
        const entries = listing[directory]
        if (entries === undefined) return { rows: [], hits: 0 }
        const out: Row[] = []
        let hits = 0
        for (const entry of entries) {
          if (!showEntry(entry, includeHidden)) continue
          const path = childPath(directory, entry.name)
          const kind = entryType(entry) === 'directory' ? 'directory' as const : 'file' as const
          const self = entry.name.toLowerCase().includes(needle)
          if (kind === 'directory') {
            const child = visit(path, depth + 1)
            if (!self && child.hits === 0) continue
            out.push({
              path,
              name: entry.name,
              kind,
              depth,
              expanded: true,
              hit: self,
              ...child.hits > 0 ? { badge: child.hits } : {},
            })
            out.push(...child.rows)
            hits += child.hits + (self ? 1 : 0)
          } else if (self) {
            out.push({ path, name: entry.name, kind, depth, expanded: false, hit: true })
            hits += 1
          }
        }
        return { rows: out, hits }
      }
      return visit('.', 0).rows
    }
    const out: Row[] = []
    const walk = (directory: string, depth: number): void => {
      const entries = listing[directory]
      if (entries === undefined) return
      for (const entry of entries) {
        if (!showEntry(entry, includeHidden)) continue
        const path = childPath(directory, entry.name)
        const kind = entryType(entry) === 'directory' ? 'directory' as const : 'file' as const
        const open = expanded.has(path)
        out.push({ path, name: entry.name, kind, depth, expanded: open, hit: false })
        if (kind === 'directory' && open) walk(path, depth + 1)
      }
    }
    walk('.', 0)
    return out
  }, [listing, expanded, includeHidden, needle])

  const hitCount = useMemo(() => rows.filter(row => row.kind === 'file' && row.hit).length, [rows])

  /** Type-to-filter: the tree owns the keystrokes while it has focus. */
  const onTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      if (filter === '') return
      event.preventDefault()
      setFilter('')
      return
    }
    if (event.key === 'Backspace') {
      // Never let a focused tree navigate the browser back.
      event.preventDefault()
      if (filter === '') return
      setFilter(current => current.slice(0, -1))
      return
    }
    if (event.key === 'Enter') {
      const first = rows.find(row => row.kind === 'file' && row.hit)
      if (first === undefined) return
      event.preventDefault()
      onOpen(first.path)
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key.length !== 1) return
    event.preventDefault()
    setFilter(current => current + event.key)
  }

  const collapseAll = (): void => {
    setExpanded(new Set())
    for (const path of [...watchers.current.keys()]) {
      if (path !== '.') unwatchTree(path)
    }
  }

  // ───── New file / directory form ─────

  const submitForm = async (): Promise<void> => {
    // A trailing slash is how the context menu seeds a folder path; it must not
    // reach the Host, which would create the directory under that name.
    const name = draft.trim().replace(/\/+$/, '')
    if (name === '') return
    const dir = parentOf(name)
    try {
      if (form === 'directory') await runtime.files.mkdir(sessionId, name)
      else await runtime.files.write(sessionId, name, '', undefined)
      setDraft('')
      setForm(undefined)
      // Refresh the folder the entry landed in and open it, so a folder created
      // from a subfolder's context menu shows up right away.
      if (dir !== '.') {
        setExpanded(current => new Set(current).add(dir))
        watch(dir)
      }
      await load(dir)
      if (form === 'file') onOpen(name)
    } catch (error) {
      onError(error instanceof CoderError ? error.message : String(error))
    }
  }

  // ───── Rename / delete / clipboard ─────

  const startRename = (path: string): void => {
    setContextMenu(null)
    setRenaming({ path, draft: baseName(path) })
  }

  const submitRename = async (): Promise<void> => {
    if (!renaming) return
    const newName = renaming.draft.trim()
    if (!newName || newName === baseName(renaming.path)) {
      setRenaming(null)
      return
    }
    const dir = parentOf(renaming.path)
    const dst = dir === '.' ? newName : `${dir}/${newName}`
    setBusy(true)
    try {
      await runtime.files.rename(sessionId, renaming.path, dst)
      setRenaming(null)
      await load(dir)
      if (selectedPath === renaming.path) onOpen(dst)
    } catch (error) {
      onError(error instanceof CoderError ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const requestDelete = (paths: readonly string[]): void => {
    setContextMenu(null)
    setConfirmDelete(paths)
  }

  const confirmDeletePaths = async (): Promise<void> => {
    if (!confirmDelete) return
    setBusy(true)
    try {
      for (const path of confirmDelete) {
        await runtime.files.remove(sessionId, path)
      }
      const dirs = new Set(confirmDelete.map(path => parentOf(path)))
      for (const dir of dirs) await load(dir)
    } catch (error) {
      onError(error instanceof CoderError ? error.message : String(error))
    } finally {
      setBusy(false)
      setConfirmDelete(null)
    }
  }

  const copyPaths = (paths: readonly string[], op: 'copy' | 'cut'): void => {
    setContextMenu(null)
    setClipboard({ paths, op })
  }

  const pasteTo = async (targetDir: string): Promise<void> => {
    if (!clipboard) return
    setContextMenu(null)
    setBusy(true)
    try {
      for (const src of clipboard.paths) {
        const name = baseName(src)
        const dst = targetDir === '.' ? name : `${targetDir}/${name}`
        if (clipboard.op === 'copy') await runtime.files.copy(sessionId, src, dst)
        else await runtime.files.rename(sessionId, src, dst)
      }
      if (clipboard.op === 'cut') setClipboard(null)
      const dirs = new Set([targetDir, ...clipboard.paths.map(path => parentOf(path))])
      for (const dir of dirs) await load(dir)
    } catch (error) {
      onError(error instanceof CoderError ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const copyPathToClipboard = (path: string): void => {
    setContextMenu(null)
    void navigator.clipboard.writeText(path)
  }

  /** Absolute Host path of one workspace-relative path; `.` is the root. */
  const absoluteOf = (path: string): string => {
    if (rootPath === '') return path
    const base = rootPath.replace(/[\\/]+$/, '')
    return path === '.' || path === '' ? base : `${base}/${path}`
  }

  /** Reveal a path in the OS file manager; the Host owns the gesture. */
  const revealPath = (path: string): void => {
    setContextMenu(null)
    const reveal = runtime.reveal
    if (reveal === undefined) {
      onError('当前环境不支持在文件管理器中显示')
      return
    }
    void reveal.call(runtime, absoluteOf(path)).then((ok) => {
      if (!ok) onError('无法在文件管理器中显示该路径')
    }).catch((error: unknown) => {
      onError(error instanceof CoderError ? error.message : String(error))
    })
  }

  /**
   * Hand one file or folder to the composer as a `@path` reference chip.
   *
   * The chip names the path; the model reads it with its own tools. Nothing is
   * pasted into the input and no listing is read up front, so an empty folder
   * no longer shows up as a `（空目录）` quote.
   */
  const addPathToChat = (path: string, kind: 'file' | 'directory'): void => {
    setContextMenu(null)
    const add = runtime.addToChat
    if (add === undefined) {
      onError('无法添加到对话：当前会话的输入框不可用')
      return
    }
    const accepted = add.call(runtime, sessionId, {
      path, startLine: 1, endLine: 1, text: '', mode: 'reference',
      ...kind === 'directory' ? { kind: 'directory' as const } : {},
    })
    if (!accepted) onError('无法添加到对话：当前会话的输入框不可用')
  }

  // The Host answers once whether it can reveal paths natively; the entry stays
  // out of the menu when it cannot (plain web, or no desktop opener).
  useEffect(() => {
    let live = true
    void runtime.canReveal?.().then((value) => { if (live) setCanReveal(value) }).catch(() => undefined)
    return () => { live = false }
  }, [runtime])

  const openContextMenu = (event: React.MouseEvent, paths: readonly string[]): void => {
    event.preventDefault()
    event.stopPropagation()
    setContextMenu({ x: event.clientX, y: event.clientY, paths })
  }

  useEffect(() => {
    if (!contextMenu) return
    const handler = (): void => setContextMenu(null)
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [contextMenu])

  useEffect(() => {
    if (!moreOpen) return
    const handler = (): void => setMoreOpen(false)
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [moreOpen])

  // ───── Keyboard shortcuts (kept from the previous explorer) ─────

  useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      if (!explorerRef.current?.contains(document.activeElement)) return
      const ctrl = event.ctrlKey || event.metaKey
      if (event.key === 'F2' && selectedPath) {
        event.preventDefault()
        startRename(selectedPath)
      } else if (event.key === 'Delete' && selectedPath) {
        event.preventDefault()
        requestDelete([selectedPath])
      } else if (ctrl && event.key === 'c' && selectedPath) {
        event.preventDefault()
        copyPaths([selectedPath], 'copy')
      } else if (ctrl && event.key === 'x' && selectedPath) {
        event.preventDefault()
        copyPaths([selectedPath], 'cut')
      } else if (ctrl && event.key === 'v' && clipboard) {
        event.preventDefault()
        const targetDir = selectedPath
          ? (rows.find(row => row.path === selectedPath)?.kind === 'directory' ? selectedPath : parentOf(selectedPath))
          : '.'
        void pasteTo(targetDir)
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [selectedPath, clipboard, rows]) // eslint-disable-line react-hooks/exhaustive-deps

  // ───── Context menu ─────

  const renderContextMenu = (): React.ReactNode => {
    if (!contextMenu) return null
    const { x, y, paths } = contextMenu
    const singlePath = paths.length === 1 ? paths[0] : undefined
    const isDir = singlePath !== undefined && (singlePath === '.' || rows.find(row => row.path === singlePath)?.kind === 'directory')
    const pasteTargetDir = isDir && singlePath !== undefined ? singlePath : (singlePath !== undefined ? parentOf(singlePath) : '.')
    // A terminal always opens on a folder: the directory itself, or its parent.
    const terminalDir = singlePath === undefined ? undefined : isDir ? singlePath : parentOf(singlePath)
    const revealLabel = document.documentElement.dataset.platform === 'darwin'
      ? '在 Finder 中显示'
      : '在文件管理器中显示'

    return (
      <div className="dc-ctxmenu" style={{ left: x, top: y }} onMouseDown={event => event.stopPropagation()}>
        {isDir && singlePath !== undefined && (
          <>
            <button type="button" className="dc-ctxmenu-item" onClick={() => { setContextMenu(null); setForm('file'); setDraft(singlePath === '.' ? '' : `${singlePath}/`) }}>
              <Icon name="file-plus" size={12} />新建文件…
            </button>
            <button type="button" className="dc-ctxmenu-item" onClick={() => { setContextMenu(null); setForm('directory'); setDraft(singlePath === '.' ? '' : `${singlePath}/`) }}>
              <Icon name="folder-plus" size={12} />新建文件夹…
            </button>
          </>
        )}
        {singlePath !== undefined && (
          <>
            <div className="dc-ctxmenu-sep" />
            {canReveal && (
              <button type="button" className="dc-ctxmenu-item" onClick={() => revealPath(singlePath)}>
                <Icon name="folder-open" size={12} />{revealLabel}
              </button>
            )}
            {onOpenTerminal !== undefined && terminalDir !== undefined && (
              <button type="button" className="dc-ctxmenu-item" onClick={() => { setContextMenu(null); onOpenTerminal(terminalDir) }}>
                <Icon name="terminal" size={12} />在集成终端中打开
              </button>
            )}
            {runtime.addToChat !== undefined && (
              <button
                type="button"
                className="dc-ctxmenu-item"
                onClick={() => void addPathToChat(singlePath, isDir ? 'directory' : 'file')}
              >
                <Icon name="chat" size={12} />添加到对话
              </button>
            )}
          </>
        )}
        {singlePath !== undefined && singlePath !== '.' && (
          <>
            <div className="dc-ctxmenu-sep" />
            <button type="button" className="dc-ctxmenu-item" onClick={() => startRename(singlePath)}>
              <Icon name="rename" size={12} />重命名
            </button>
            <button type="button" className="dc-ctxmenu-item" onClick={() => requestDelete(paths)}>
              <Icon name="trash" size={12} />删除…
            </button>
          </>
        )}
        {singlePath !== '.' && (
          <>
            <div className="dc-ctxmenu-sep" />
            <button type="button" className="dc-ctxmenu-item" onClick={() => copyPaths(paths, 'copy')}>
              <Icon name="copy" size={12} />复制
            </button>
            <button type="button" className="dc-ctxmenu-item" onClick={() => copyPaths(paths, 'cut')}>
              <Icon name="cut" size={12} />剪切
            </button>
          </>
        )}
        {clipboard && (
          <button type="button" className="dc-ctxmenu-item" onClick={() => void pasteTo(pasteTargetDir)}>
            <Icon name="paste" size={12} />粘贴
          </button>
        )}
        {singlePath !== undefined && (
          <>
            <div className="dc-ctxmenu-sep" />
            <button type="button" className="dc-ctxmenu-item" onClick={() => copyPathToClipboard(absoluteOf(singlePath))}>
              <Icon name="copy" size={12} />复制路径
            </button>
            <button type="button" className="dc-ctxmenu-item" onClick={() => copyPathToClipboard(singlePath)}>
              <Icon name="copy" size={12} />复制相对路径
            </button>
          </>
        )}
      </div>
    )
  }

  const renderDeleteConfirm = (): React.ReactNode => {
    if (!confirmDelete) return null
    const firstPath = confirmDelete[0]
    const label = confirmDelete.length === 1 && firstPath !== undefined
      ? `确定要删除 "${baseName(firstPath)}" 吗？`
      : `确定要删除这 ${confirmDelete.length} 个项目吗？`
    return (
      <div className="dc-modal-backdrop" onClick={() => setConfirmDelete(null)}>
        <div className="dc-modal" onClick={event => event.stopPropagation()}>
          <div className="dc-modal-title">删除确认</div>
          <div className="dc-modal-body">{label}</div>
          <div className="dc-modal-actions">
            <button type="button" className="dc-iconbtn" onClick={() => setConfirmDelete(null)}>取消</button>
            <button type="button" className="dc-iconbtn" data-danger="true" onClick={() => void confirmDeletePaths()}>
              {busy ? '删除中…' : '删除'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ───── Rows ─────

  const indents = (depth: number) => (
    <span className="dc-indents" aria-hidden="true">
      {Array.from({ length: depth }, (_, index) => <span key={index} className="dc-indent" />)}
    </span>
  )

  const treeRow = (row: Row) => {
    const isCut = clipboard?.op === 'cut' && clipboard.paths.includes(row.path)
    const change = row.kind === 'file' ? changes.get(row.path) : undefined

    if (renaming?.path === row.path) {
      return (
        <div key={row.path} className="dc-row dc-row-renaming">
          {indents(row.depth)}
          <span className="dc-twistie">
            {row.kind === 'directory' ? <Icon name={row.expanded ? 'chevron' : 'chevron-right'} size={10} /> : null}
          </span>
          <FileIcon name={row.name} kind={row.kind} expanded={row.expanded} />
          <input
            className="dc-rename-input"
            autoFocus
            value={renaming.draft}
            onChange={event => setRenaming({ path: renaming.path, draft: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); void submitRename() }
              if (event.key === 'Escape') setRenaming(null)
            }}
            onBlur={() => void submitRename()}
          />
        </div>
      )
    }

    return (
      <div
        key={row.path}
        role="treeitem"
        tabIndex={-1}
        aria-level={row.depth + 1}
        aria-expanded={row.kind === 'directory' ? row.expanded : undefined}
        aria-selected={cursor === row.path || selectedPath === row.path}
        className="dc-row"
        data-selected={cursor === row.path || selectedPath === row.path || undefined}
        data-cut={isCut || undefined}
        onClick={() => {
          treeRef.current?.focus()
          setCursor(row.path)
          if (row.kind === 'directory') {
            // A filtered row looks expanded; clearing the filter and opening it
            // keeps the click from reading as "collapse".
            if (needle !== '') {
              setFilter('')
              setExpanded(current => new Set(current).add(row.path))
              if (listing[row.path] === undefined) void load(row.path)
              watch(row.path)
              return
            }
            toggle(row.path)
          } else {
            onOpen(row.path)
          }
        }}
        onContextMenu={event => openContextMenu(event, [row.path])}
        onDoubleClick={() => { if (row.kind === 'file') startRename(row.path) }}
      >
        {indents(row.depth)}
        <span className="dc-twistie">
          {row.kind === 'directory' ? <Icon name={row.expanded ? 'chevron' : 'chevron-right'} size={10} /> : null}
        </span>
        <FileIcon name={row.name} kind={row.kind} expanded={row.expanded} />
        <span className="dc-row-name" data-change={change}><Highlight text={row.name} needle={needle} /></span>
        {row.badge !== undefined && <span className="dc-badge" title={`包含 ${row.badge} 个匹配`}>{row.badge}</span>}
        {change !== undefined && (
          <span
            className="dc-row-change"
            data-kind={change}
            aria-label={CHANGE_LABEL[change]}
            title={CHANGE_LABEL[change]}
          >
            {CHANGE_LETTER[change]}
          </span>
        )}
      </div>
    )
  }

  // ───── Content ─────

  const content = (
    <>
      <div className="dc-explorer-head">
        <span className="dc-explorer-title">资源管理器</span>
        <span className="dc-spacer" />
        <button
          type="button"
          className="dc-iconbtn"
          onClick={() => { setForm('file'); setDraft('') }}
          title="新建文件"
          aria-label="新建文件"
        >
          <Icon name="file-plus" />
        </button>
        <button
          type="button"
          className="dc-iconbtn"
          onClick={() => { setForm('directory'); setDraft('') }}
          title="新建文件夹"
          aria-label="新建文件夹"
        >
          <Icon name="folder-plus" />
        </button>
        <button
          type="button"
          className="dc-iconbtn"
          onClick={() => { setListing({}); void load('.'); for (const path of expanded) void load(path) }}
          title="刷新"
          aria-label="刷新"
        >
          <Icon name="refresh" />
        </button>
        <button
          type="button"
          className="dc-iconbtn"
          onClick={collapseAll}
          title="全部折叠"
          aria-label="全部折叠"
        >
          <Icon name="collapse" />
        </button>
        <span className="dc-more">
          <button
            type="button"
            className="dc-iconbtn"
            data-active={moreOpen || undefined}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            title="更多"
            aria-label="更多"
            onClick={() => setMoreOpen(value => !value)}
          >
            <Icon name="more" />
          </button>
          {moreOpen && (
            <div className="dc-menu" role="menu" onMouseDown={event => event.stopPropagation()}>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={showOpenEditors}
                className="dc-menu-item"
                onClick={() => { setShowOpenEditors(value => !value); setMoreOpen(false) }}
              >
                <span className="dc-menu-check">{showOpenEditors && <Icon name="check" size={11} />}</span>
                打开的编辑器
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={includeHidden}
                className="dc-menu-item"
                onClick={() => { setIncludeHidden(value => !value); setMoreOpen(false) }}
              >
                <span className="dc-menu-check">{includeHidden && <Icon name="check" size={11} />}</span>
                显示隐藏文件
                <span className="dc-menu-hint">.</span>
              </button>
            </div>
          )}
        </span>
      </div>
      {form !== undefined && (
        <form className="dc-inline-form" onSubmit={(event) => { event.preventDefault(); void submitForm() }}>
          <input
            autoFocus
            value={draft}
            onChange={event => setDraft(event.target.value)}
            placeholder={form === 'file' ? '新文件路径（相对工作区）' : '新目录路径'}
            aria-label={form === 'file' ? '新文件路径' : '新目录路径'}
            onKeyDown={(event) => { if (event.key === 'Escape') setForm(undefined) }}
          />
          <button type="submit" className="dc-iconbtn" title="创建">创建</button>
        </form>
      )}
      {/* The blank area below the rows offers the root folder's menu. */}
      <div
        className="dc-explorer-scroll"
        onContextMenu={(event) => {
          if (event.defaultPrevented) return
          openContextMenu(event, ['.'])
        }}
      >
        {showOpenEditors && <OpenEditors sessionId={sessionId} rootPath={rootPath} />}
        <div
          role="treeitem"
          aria-expanded={rootOpen}
          aria-level={1}
          tabIndex={-1}
          className="dc-row dc-row-root"
          data-selected={selectedPath === '.' || undefined}
          onClick={() => { treeRef.current?.focus(); setRootOpen(value => !value) }}
          onContextMenu={event => openContextMenu(event, ['.'])}
        >
          <span className="dc-twistie"><Icon name={rootOpen ? 'chevron' : 'chevron-right'} size={10} /></span>
          <FileIcon name={rootName} kind="directory" expanded={rootOpen} />
          <span className="dc-row-name">{rootName}</span>
        </div>
        {rootOpen && (
          <div
            ref={treeRef}
            className="dc-tree"
            role="tree"
            tabIndex={0}
            aria-label={rootPath}
            onKeyDown={onTreeKeyDown}
            onContextMenu={(event) => {
              if (event.target === event.currentTarget) openContextMenu(event, ['.'])
            }}
          >
            {needle !== '' && (
              <div className="dc-find" role="status">
                <Icon name="search" size={12} />
                <span className="dc-find-text">{filter}</span>
                <span className="dc-find-count">{hitCount} 项匹配</span>
                <button
                  type="button"
                  className="dc-iconbtn"
                  title="清除过滤 (Esc)"
                  aria-label="清除过滤"
                  onClick={() => setFilter('')}
                >
                  <Icon name="close" size={11} />
                </button>
              </div>
            )}
            {rows.map(treeRow)}
            {rows.length === 0 && (
              <div className="dc-tree-empty">
                {/* The first listing has not landed yet; do not flash "empty". */}
                {needle !== '' ? '未找到匹配项' : listing['.'] === undefined ? '正在载入…' : '此工作区为空'}
              </div>
            )}
          </div>
        )}
      </div>
      {clipboard && (
        <div className="dc-clipboard-hint">
          {clipboard.op === 'copy' ? '复制' : '剪切'}了 {clipboard.paths.length} 项
          <button type="button" className="dc-clipboard-clear" onClick={() => setClipboard(null)} title="清除">
            <Icon name="close" size={11} />
          </button>
        </div>
      )}
    </>
  )

  return (
    <>
      {renderContextMenu()}
      {renderDeleteConfirm()}
      {narrow ? (
        <section ref={explorerRef} className="dc-explorer" data-narrow="true" aria-label="资源管理器" data-dsh-coder-explorer="">
          <div className="dc-explorer-rail">
            <span className="dc-explorer-rail-mark" aria-hidden="true"><Icon name="explorer" size={15} /></span>
            <button
              type="button"
              className="dc-iconbtn"
              onClick={() => { setForm('file'); setDraft('') }}
              title="新建文件"
              aria-label="新建文件"
            >
              <Icon name="file-plus" />
            </button>
            <button
              type="button"
              className="dc-iconbtn"
              onClick={collapseAll}
              title="全部折叠"
              aria-label="全部折叠"
            >
              <Icon name="collapse" />
            </button>
          </div>
          {/* Hover or keyboard focus reveals the full tree over the editor. */}
          <div className="dc-explorer-flyout">{content}</div>
        </section>
      ) : (
        <section ref={explorerRef} className="dc-explorer" aria-label="资源管理器" data-dsh-coder-explorer="">
          {content}
        </section>
      )}
    </>
  )
}
