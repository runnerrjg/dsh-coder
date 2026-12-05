/**
 * Tabbed Monaco editor over the Session workspace.
 *
 * One editor instance and one model per path keep switching cheap; a per-file
 * watcher reports disk writes so an agent edit can be reviewed as a diff
 * against the version this editor loaded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CoderRuntime } from '../services.ts'
import { CoderError } from '../services.ts'
import {
  baseName, changesOf, dismissedOf, dirtyTabsOf, editorScopeOf, languageOf, provideEditorBridge, SETTINGS_TAB,
  tabsOf, useStore,
} from '../store.ts'
import { createEditor, disposeModel, ensureModel, isModelFor, modelFor, modelPath, monaco } from './monaco.ts'
import { Breadcrumbs } from './Breadcrumbs.tsx'
import { ChangeReview } from './ChangeReview.tsx'
import { DiffOverlay } from './DiffOverlay.tsx'
import { PreviewPane } from './PreviewPane.tsx'
import { isImagePath } from './media.ts'
import { SettingsDialog } from '../settings/SettingsDialog.tsx'
import { Icon } from '../ui/Icon.tsx'

/** Props of the editor column. */
export interface EditorAreaProps {
  readonly runtime: CoderRuntime
  readonly sessionId: string
  /**
   * Workspace root of the Session, empty until resolved. Tabs are scoped by it —
   * not by the Session — so another chat in the same folder keeps the column.
   */
  readonly rootPath: string
  readonly openTarget?: { readonly path: string, readonly nonce: number } | undefined
  onError(message: string): void
  onNotice(message: string): void
  onFileChanged(path: string): void
  onCursor(line: number, column: number): void
  onActivePath(path: string | undefined): void
}

/** What this editor knows about one loaded file. */
interface FileState {
  version: string
  saved: string
}

/**
 * An agent write waiting for the user's decision: the disk text and the version
 * it carries. The buffer keeps the pre-write text until the review resolves, so
 * the change is visible where it will land instead of silently reloading.
 */
interface PendingWrite {
  readonly disk: string
  readonly version: string
}

/** Editor column component. */
export function EditorArea({
  runtime, sessionId, rootPath, openTarget, onError, onNotice, onFileChanged, onCursor, onActivePath,
}: EditorAreaProps) {
  // Tabs belong to the workspace: starting another chat in the same folder must
  // leave the column exactly as it was.
  const scope = editorScopeOf(sessionId, rootPath)
  const store = tabsOf(scope)
  const tabs = useStore(store)
  // Buffer state is shared so the Open Editors section can render the same
  // unsaved markers the tab strip shows.
  const dirtyStore = dirtyTabsOf(scope)
  const dirty = useStore(dirtyStore)
  // The same decorations the explorer shows, so a tab and its row agree.
  const changes = useStore(changesOf(scope))
  const dismissed = useStore(dismissedOf(scope))
  const [stale, setStale] = useState<Readonly<Record<string, string>>>({})
  const [pendingWrites, setPendingWrites] = useState<Readonly<Record<string, PendingWrite>>>({})
  const pendingRef = useRef(pendingWrites)
  pendingRef.current = pendingWrites
  // Versions whose review was already decided in this column, so closing and
  // reopening a tab shows the settled text instead of the same diff again.
  const settledReviews = useRef(new Map<string, string>())
  // One write chain per path: text typed into a review is persisted as it is
  // written, and a decision queued behind it must not race that version.
  const writeChains = useRef(new Map<string, Promise<void>>())
  // Texts this column wrote itself, so the watcher does not mistake a typed edit
  // for an agent write and announce it. A few are kept because the filesystem
  // event can arrive after a later keystroke already replaced the file.
  const ownWrites = useRef(new Map<string, string[]>())
  // Latest text and version a review's own hand edits produced, which is what
  // its proposal compares and writes against from then on.
  const persistedProposal = useRef(new Map<string, { text: string, version: string }>())
  const [diffPath, setDiffPath] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  // Breadcrumbs own the view switches: rendered Markdown instead of source
  // (the default for a Markdown file), and a per-file language override that
  // does not touch the file on disk.
  const [previewing, setPreviewing] = useState(false)
  const [languages, setLanguages] = useState<Readonly<Record<string, string>>>({})
  const [revision, setRevision] = useState(0)
  const previewingRef = useRef(false)
  previewingRef.current = previewing
  const languagesRef = useRef(languages)
  languagesRef.current = languages
  // Image tabs paint a picture instead of holding a Monaco model: an SVG read
  // as text would show its markup, which is not what clicking an image means.
  // The ref is the loaded set the open path checks; the state drives the paint.
  const [images, setImages] = useState<Readonly<Record<string, string>>>({})
  const imagesRef = useRef<Readonly<Record<string, string>>>({})
  imagesRef.current = images
  const container = useRef<HTMLDivElement | null>(null)
  const tabsRef = useRef<HTMLDivElement | null>(null)
  const editor = useRef<ReturnType<typeof createEditor> | null>(null)
  const files = useRef(new Map<string, FileState>())
  const watchers = useRef(new Map<string, () => void>())
  const activePath = tabs.active
  // Settings is a tab like a file, but it owns no buffer: everything that reads
  // a path for content works on `filePath` so the surfaces stay apart.
  const settingsTab = activePath === SETTINGS_TAB
  const filePath = settingsTab ? undefined : activePath
  // Callbacks stay out of the editor's lifetime: the instance is created once
  // and never rebuilt just because an owner re-rendered (a rebuild would drop
  // the attached model and leave the pane blank).
  const callbacks = useRef({ onCursor, onError, onNotice, onFileChanged, onActivePath })
  useEffect(() => { callbacks.current = { onCursor, onError, onNotice, onFileChanged, onActivePath } })

  const activeRef = useRef(activePath)
  activeRef.current = activePath

  // A tab is appended at the end of the strip, so a file opened from the
  // explorer or the change list can land past the right edge; keep the active
  // one in view, which is also where its working-tree color is read.
  useEffect(() => {
    if (activePath === undefined) return
    const tab = tabsRef.current?.querySelector<HTMLElement>('.dc-tab[data-active="true"]')
    // Optional: non-browser renderers (tests) may not implement scrolling.
    tab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activePath])

  // The editor instance outlives re-renders, so the action it registers reads
  // the current Session through a ref instead of a stale closure.
  const env = useRef({ runtime, sessionId })
  env.current = { runtime, sessionId }

  useEffect(() => {
    const element = container.current
    if (element === null) return
    const instance = createEditor(element)
    editor.current = instance
    // A remount inside the same Session keeps showing the tab that was active.
    const path = activeRef.current
    if (path !== undefined && path !== SETTINGS_TAB) {
      const language = languagesRef.current[path] ?? languageOf(path)
      instance.setModel(ensureModel(path, files.current.get(path)?.saved ?? '', language))
    }
    const cursor = instance.onDidChangeCursorPosition((event) => {
      callbacks.current.onCursor(event.position.lineNumber, event.position.column)
    })
    const addToChat = instance.addAction({
      id: 'dsh-coder.add-to-chat',
      label: '添加到对话',
      // Sits with Cut/Copy/Paste, and only shows while text is selected.
      contextMenuGroupId: '9_cutcopypaste',
      contextMenuOrder: 20,
      precondition: 'editorHasSelection',
      run: () => {
        const model = instance.getModel()
        const selection = instance.getSelection()
        const path = modelPath(model)
        if (model === null || selection === null || path === undefined) return
        const text = model.getValueInRange(selection)
        if (text.trim() === '') return
        const fragment = {
          path,
          startLine: selection.startLineNumber,
          endLine: selection.endLineNumber,
          text,
        }
        const current = env.current
        if (current.runtime.addToChat?.(current.sessionId, fragment) !== true) {
          callbacks.current.onNotice('无法添加到对话：当前会话的输入框不可用')
        }
      },
    })
    return () => {
      addToChat.dispose()
      cursor.dispose()
      instance.dispose()
      editor.current = null
    }
  }, [])

  useEffect(() => { onActivePath(filePath) }, [filePath, onActivePath])

  useEffect(() => {
    const instance = editor.current
    if (instance === null) return
    const override = filePath === undefined ? undefined : languagesRef.current[filePath]
    // An image or settings tab owns no model: detaching leaves the column to
    // that surface instead of painting whatever text buffer was open before it.
    const model = filePath === undefined || isImagePath(filePath)
      ? null
      : ensureModel(filePath, files.current.get(filePath)?.saved ?? '', override ?? languageOf(filePath))
    instance.setModel(model)
    if (model !== null && override !== undefined) monaco.editor.setModelLanguage(model, override)
    // Switching models is invisible to React, so the preview — which reads the
    // live model — has to be told to re-run. Without this, going from one
    // Markdown tab to another keeps painting the previous file's text.
    setRevision(value => value + 1)
    // Markdown opens rendered, like a document; the breadcrumbs toggle swaps
    // the active tab back to its source. Any other file has no rendered view.
    setPreviewing(filePath !== undefined
      && !isImagePath(filePath)
      && (override ?? languageOf(filePath)) === 'markdown')
  }, [activePath])

  const markDirty = useCallback((path: string) => {
    // A pending review holds accepted hunks in the buffer on purpose: that is
    // not an unsaved edit of the user's, it is a decision still in progress.
    if (pendingRef.current[path] !== undefined) return
    const state = files.current.get(path)
    const model = editor.current?.getModel() ?? null
    if (state === undefined) return
    const changed = isModelFor(model, path) ? model.getValue() !== state.saved : false
    dirtyStore.set((current) => {
      const next = new Set(current)
      if (changed) next.add(path)
      else next.delete(path)
      return next
    })
  }, [dirtyStore])

  useEffect(() => {
    const instance = editor.current
    if (instance === null) return
    const subscription = instance.onDidChangeModelContent(() => {
      const path = modelPath(instance.getModel())
      if (path !== undefined) markDirty(path)
      // While the preview is open it follows the buffer as it is typed.
      if (previewingRef.current) setRevision(value => value + 1)
    })
    return () => subscription.dispose()
  }, [markDirty, activePath])

  const watchFile = useCallback((path: string) => {
    if (watchers.current.has(path)) return
    const dispose = runtime.files.watch(sessionId, path, async () => {
      const state = files.current.get(path)
      if (state === undefined) return
      try {
        const disk = await runtime.files.read(sessionId, path)
        if (disk.version === state.version) return
        // The user's own typing in the review was written through; treat it as
        // part of the proposal instead of a new agent write to announce.
        if (ownWrites.current.get(path)?.includes(disk.text) === true && pendingRef.current[path] !== undefined) {
          // Only the version the watcher compares against moves: replacing the
          // pending entry would remount the review under the caret.
          files.current.set(path, { version: disk.version, saved: state.saved })
          return
        }
        callbacks.current.onFileChanged(path)
        // A real agent write supersedes any hand edit this column persisted.
        persistedProposal.current.delete(path)
        ownWrites.current.delete(path)
        const model = editor.current?.getModel() ?? null
        // While a review is open the buffer may hold already-accepted hunks, so
        // the difference from the saved text is the review's, not a user edit.
        const reviewing = pendingRef.current[path] !== undefined
        const localDirty = !reviewing && isModelFor(model, path) && model.getValue() !== state.saved
        if (localDirty) {
          // Local edits and an agent write collide: keep both and let the
          // banner drive the manual compare instead of reviewing over them.
          setStale(current => ({ ...current, [path]: disk.text }))
          return
        }
        const buffer = isModelFor(model, path) ? model.getValue() : state.saved
        if (buffer === disk.text) {
          // The write landed on text the buffer already shows (a revert, or a
          // version-only touch): nothing to review.
          files.current.set(path, { version: disk.version, saved: disk.text })
          setPendingWrites((current) => {
            if (current[path] === undefined) return current
            const next = { ...current }
            delete next[path]
            return next
          })
          setRevision(value => value + 1)
          return
        }
        // Leave the buffer on the text the user last saw and open a review:
        // the write is shown where it will land, with one decision per hunk.
        setPendingWrites(current => ({ ...current, [path]: { disk: disk.text, version: disk.version } }))
        callbacks.current.onNotice(`${baseName(path)} 有新的 Agent 修改，待确认`)
      } catch (error) {
        if (!(error instanceof CoderError)) console.error('[dsh-coder] reload failed:', error)
      }
    })
    watchers.current.set(path, dispose)
  }, [runtime, sessionId])

  /**
   * Text the agent's first write replaced, when this path still has a change
   * the user has not accepted or dismissed yet.
   * @param path - workspace-relative path about to be opened.
   * @returns the baseline, or undefined when no review should open.
   */
  const reviewBaseline = useCallback(async (path: string): Promise<string | undefined> => {
    if (changesOf(scope).getSnapshot().get(path) === undefined) return undefined
    if (dismissedOf(scope).getSnapshot().has(path)) return undefined
    const baseline = runtime.files.baseline
    if (baseline === undefined) return undefined
    try {
      return (await baseline(sessionId, path)) ?? undefined
    } catch {
      return undefined
    }
  }, [runtime, sessionId, scope])

  const open = useCallback(async (path: string, activate = true) => {
    if (activate) {
      store.set((current) => {
        const paths = current.paths.includes(path) ? current.paths : [...current.paths, path]
        return { paths, active: path }
      })
    }
    if (files.current.has(path)) return
    if (isImagePath(path) && imagesRef.current[path] !== undefined) return
    setLoading(true)
    try {
      // An image never becomes text: no model, no watcher, and no write path,
      // so a picture cannot be saved back as the empty buffer it has none of.
      if (isImagePath(path)) {
        const image = await runtime.files.media(sessionId, path)
        setImages(current => ({ ...current, [path]: image.dataUrl }))
        return
      }
      const file = await runtime.files.read(sessionId, path)
      const language = languagesRef.current[path] ?? languageOf(path)
      // A file the agent changed while it was closed opens straight into the
      // review: the buffer starts on the text the write replaced, so the inline
      // diff and its Keep/Undo pair are the same ones an open buffer gets.
      const baseline = settledReviews.current.get(path) === file.version
        ? undefined
        : await reviewBaseline(path)
      if (baseline !== undefined && baseline !== file.text) {
        files.current.set(path, { version: file.version, saved: baseline })
        modelFor(path, baseline, language)
        persistedProposal.current.delete(path)
        setPendingWrites(current => ({ ...current, [path]: { disk: file.text, version: file.version } }))
      } else {
        files.current.set(path, { version: file.version, saved: file.text })
        modelFor(path, file.text, language)
      }
      // A load writes the model outside the editor's change stream, so the
      // rendered view has to be told the buffer it shows is now filled in.
      setRevision(value => value + 1)
      watchFile(path)
    } catch (error) {
      callbacks.current.onError(error instanceof CoderError ? error.message : String(error))
      // An unreadable file leaves no tab behind, the way a failed editor input
      // does in VS Code; keeping it would show an empty editor with no reason.
      store.set((current) => {
        const paths = current.paths.filter(candidate => candidate !== path)
        return { paths, active: current.active === path ? paths.at(-1) : current.active }
      })
    } finally {
      setLoading(false)
    }
  }, [runtime, sessionId, store, watchFile, reviewBaseline])

  useEffect(() => {
    if (openTarget !== undefined) void open(openTarget.path)
    // The nonce is the request identity: re-opening the same path is a no-op.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTarget?.nonce])

  // Tabs are persisted but file contents are not, so a reload restores paths
  // without models. Load them in the background and leave the active tab alone.
  useEffect(() => {
    for (const path of tabs.paths) {
      if (!files.current.has(path)) void open(path, false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const close = useCallback((path: string): void => {
    const current = store.getSnapshot()
    const paths = current.paths.filter(candidate => candidate !== path)
    store.set({ paths, active: current.active === path ? paths.at(-1) : current.active })
    watchers.current.get(path)?.()
    watchers.current.delete(path)
    files.current.delete(path)
    disposeModel(path)
    setImages((current) => {
      if (current[path] === undefined) return current
      const next = { ...current }
      delete next[path]
      return next
    })
    dirtyStore.set((dirtyPaths) => {
      if (!dirtyPaths.has(path)) return dirtyPaths
      const next = new Set(dirtyPaths)
      next.delete(path)
      return next
    })
    setStale((current) => {
      const next = { ...current }
      delete next[path]
      return next
    })
    persistedProposal.current.delete(path)
    ownWrites.current.delete(path)
    setPendingWrites((current) => {
      if (current[path] === undefined) return current
      const next = { ...current }
      delete next[path]
      return next
    })
  }, [store, dirtyStore])

  // Open Editors drives the same open/close entry points the tab strip uses.
  useEffect(() => provideEditorBridge(scope, {
    open: (path) => { void open(path) },
    close,
    closeAll: () => {
      for (const path of [...store.getSnapshot().paths]) close(path)
    },
  }), [scope, open, close, store])

  const save = useCallback(async (path: string) => {
    // A picture has no buffer to write: saving it would replace the image with
    // empty text, so the shortcut and the save button both stop here.
    if (isImagePath(path)) return
    if (pendingRef.current[path] !== undefined) {
      onNotice('请先接受或放弃待确认的 Agent 修改')
      return
    }
    const state = files.current.get(path)
    if (state === undefined) return
    // The buffer is what gets saved: `modelFor` would rewrite an existing model
    // from the last saved text and drop the edit right before writing it.
    const model = ensureModel(path, state.saved, languageOf(path))
    try {
      const result = await runtime.files.write(sessionId, path, model.getValue(), state.version)
      files.current.set(path, { version: result.version, saved: model.getValue() })
      dirtyStore.set((current) => {
        const next = new Set(current)
        next.delete(path)
        return next
      })
      setStale((current) => {
        const next = { ...current }
        delete next[path]
        return next
      })
      onNotice(`已保存 ${baseName(path)}`)
    } catch (error) {
      onError(error instanceof CoderError ? error.message : String(error))
    }
  }, [runtime, sessionId, onNotice, onError])

  // ───── Agent write review ─────

  /** Drop one path's pending write; the buffer already reflects the decision. */
  const clearPending = useCallback((path: string): void => {
    setPendingWrites((current) => {
      if (current[path] === undefined) return current
      const next = { ...current }
      delete next[path]
      return next
    })
  }, [])

  const clearDirty = useCallback((path: string): void => {
    dirtyStore.set((current) => {
      if (current.has(path)) {
        const next = new Set(current)
        next.delete(path)
        return next
      }
      return current
    })
  }, [dirtyStore])

  /**
   * Persist text the user typed into a review, so a manual edit lands as it is
   * written instead of waiting for 保留.
   *
   * Writes for one path are chained: the review's proposal and the disk version
   * it replaces have to move together, or the next edit would be rejected for a
   * stale version.
   */
  const persistProposal = useCallback((path: string, text: string): Promise<void> => {
    const previous = writeChains.current.get(path) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(async () => {
      const review = pendingRef.current[path]
      const state = files.current.get(path)
      const current = persistedProposal.current.get(path)
      if (review === undefined || state === undefined || text === (current?.text ?? review.disk)) return
      try {
        const own = ownWrites.current.get(path) ?? []
        if (!own.includes(text)) own.push(text)
        if (own.length > 4) own.shift()
        ownWrites.current.set(path, own)
        const result = await runtime.files.write(sessionId, path, text, current?.version ?? review.version)
        // The proposal the review shows is now what disk holds. It lives beside
        // the pending entry instead of inside it: replacing that state would
        // rebuild the review editor and drop the caret on every pause.
        persistedProposal.current.set(path, { text, version: result.version })
        // The buffer still holds the pre-agent baseline, so only the version the
        // watcher compares against moves.
        files.current.set(path, { version: result.version, saved: state.saved })
        settledReviews.current.set(path, result.version)
      } catch (error) {
        callbacks.current.onError(error instanceof CoderError ? error.message : String(error))
      }
    })
    writeChains.current.set(path, next)
    return next
  }, [runtime, sessionId])

  /**
   * Write back the text the review's decisions produced.
   *
   * A review that ends on the agent's text needs no write at all: the Host
   * already saved it, and adopting its version keeps a later save from
   * conflicting. Anything else — some hunks undone, or every one of them — is
   * written from the buffer's baseline so disk and editor agree again.
   */
  const settleReview = useCallback(async (path: string, text: string): Promise<void> => {
    // Typing in the review is written through as it happens; a decision must
    // wait for that write, or it would conflict with the version it produced.
    const writing = writeChains.current.get(path)
    if (writing !== undefined) await writing.catch(() => {})
    const review = pendingRef.current[path]
    const state = files.current.get(path)
    if (review === undefined || state === undefined) return
    // Hand edits were written through, so the review's proposal and disk are
    // already the same text and version.
    const persisted = persistedProposal.current.get(path)
    const diskText = persisted?.text ?? review.disk
    const diskVersion = persisted?.version ?? review.version
    modelFor(path, text, languagesRef.current[path] ?? languageOf(path))
    try {
      if (text === diskText) {
        files.current.set(path, { version: diskVersion, saved: diskText })
        settledReviews.current.set(path, diskVersion)
      } else {
        const result = await runtime.files.write(sessionId, path, text, diskVersion)
        files.current.set(path, { version: result.version, saved: text })
        settledReviews.current.set(path, result.version)
      }
      persistedProposal.current.delete(path)
      ownWrites.current.delete(path)
      clearPending(path)
      clearDirty(path)
      setRevision(value => value + 1)
      callbacks.current.onNotice(text === diskText
        ? `已接受 ${baseName(path)} 的全部修改`
        : text === state.saved
          ? `已放弃 ${baseName(path)} 的 Agent 修改`
          : `已保存 ${baseName(path)} 的部分修改`)
    } catch (error) {
      callbacks.current.onError(error instanceof CoderError ? error.message : String(error))
    }
  }, [runtime, sessionId, clearDirty, clearPending])

  /** Take the proposal at once, including text the user typed into the review. */
  const acceptAll = useCallback((path: string, text: string): void => {
    if (pendingRef.current[path] === undefined) return
    void settleReview(path, text)
  }, [settleReview])

  /** Keep the buffer's lines everywhere, restoring the file on disk. */
  const rejectAll = useCallback((path: string): void => {
    const state = files.current.get(path)
    if (state === undefined) return
    void settleReview(path, state.saved)
  }, [settleReview])

  /**
   * Close a review whose change is gone from the list.
   *
   * An accepted or reverted file has nothing left to decide, so the buffer takes
   * whatever disk now holds instead of the review's proposal: accepting keeps the
   * agent text, reverting restores the baseline, and this column follows both.
   */
  const dropReview = useCallback(async (path: string): Promise<void> => {
    const writing = writeChains.current.get(path)
    if (writing !== undefined) await writing.catch(() => {})
    if (pendingRef.current[path] === undefined) return
    try {
      const disk = await runtime.files.read(sessionId, path)
      modelFor(path, disk.text, languagesRef.current[path] ?? languageOf(path))
      files.current.set(path, { version: disk.version, saved: disk.text })
      settledReviews.current.set(path, disk.version)
      persistedProposal.current.delete(path)
      ownWrites.current.delete(path)
      clearPending(path)
      clearDirty(path)
      setRevision(value => value + 1)
    } catch (error) {
      callbacks.current.onError(error instanceof CoderError ? error.message : String(error))
    }
  }, [runtime, sessionId, clearDirty, clearPending])

  // Accepting in the change list dismisses the file: the review has been decided
  // elsewhere, so it must not keep sitting over the editor.
  useEffect(() => {
    for (const path of Object.keys(pendingWrites)) {
      if (dismissed.has(path)) void dropReview(path)
    }
  }, [pendingWrites, dismissed, dropReview])

  /** Buffer text of one path, without touching its model. */
  const bufferOf = (path: string): string => {
    const model = editor.current?.getModel() ?? null
    return isModelFor(model, path) ? model.getValue() : (files.current.get(path)?.saved ?? '')
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (filePath !== undefined) void save(filePath)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [filePath, save])

  const staleText = filePath === undefined ? undefined : stale[filePath]
  const review = filePath === undefined ? undefined : pendingWrites[filePath]
  const activeLanguage = filePath === undefined ? undefined : (languages[filePath] ?? languageOf(filePath))
  // A picture is not editable text: its tab hides the save action, the view
  // toggle and the language picker, all of which would act on an empty model.
  const activeImage = filePath === undefined ? undefined : images[filePath]
  const imageTab = filePath !== undefined && isImagePath(filePath)
  // Read from the live model so the preview follows unsaved edits too; the
  // revision state refreshes it on each keystroke and once a load fills the
  // buffer, since neither always reaches the editor's change stream.
  const previewSource = useMemo(() => {
    if (!previewing || filePath === undefined) return ''
    const model = editor.current?.getModel() ?? null
    // During the render that follows a tab switch the editor still holds the
    // previous tab's model; show the target's saved text rather than the wrong
    // buffer, and let the bump in the switch effect paint the live text.
    return isModelFor(model, filePath) ? model.getValue() : (files.current.get(filePath)?.saved ?? '')
  }, [previewing, filePath, revision])

  const changeLanguage = (language: string): void => {
    if (filePath === undefined) return
    const next = { ...languages, [filePath]: language }
    languagesRef.current = next
    setLanguages(next)
    const model = editor.current?.getModel() ?? null
    if (model !== null) monaco.editor.setModelLanguage(model, language)
    // Only Markdown has a rendered view; retagging must not leave it covering
    // the editor with no toggle left to dismiss it.
    if (language !== 'markdown') setPreviewing(false)
  }

  return (
    <div className="dc-editor-wrap">
      <div className="dc-tabs" role="tablist" aria-label="打开的编辑器" ref={tabsRef}>
        {tabs.paths.map(path => (
          <div
            key={path}
            className="dc-tab"
            data-active={path === activePath}
            data-change={changes.get(path)}
            role="tab"
            aria-selected={path === activePath}
          >
            <button
              type="button"
              className="dc-tab-name"
              onClick={() => store.set(current => ({ ...current, active: path }))}
              title={path === SETTINGS_TAB ? 'Coder 设置' : path}
            >
              {path === SETTINGS_TAB ? '设置' : baseName(path)}
            </button>
            {pendingWrites[path] !== undefined && <span className="dc-tab-review" title="有 Agent 修改待确认" />}
            {dirty.has(path) && <span className="dc-tab-dirty" aria-label="未保存" />}
            <button
              type="button"
              className="dc-tab-close"
              aria-label={`关闭 ${path === SETTINGS_TAB ? '设置' : baseName(path)}`}
              onClick={() => close(path)}
            >
              ×
            </button>
          </div>
        ))}
        <span className="dc-spacer" />
        {filePath !== undefined && !imageTab && (
          <button
            type="button"
            className="dc-iconbtn"
            data-primary={dirty.has(filePath)}
            onClick={() => void save(filePath)}
            title="保存 (Cmd/Ctrl+S)"
            aria-label="保存"
          >
            <Icon name="save" />
          </button>
        )}
      </div>
      {filePath !== undefined && activeLanguage !== undefined && (
        <Breadcrumbs
          runtime={runtime}
          sessionId={sessionId}
          path={filePath}
          language={activeLanguage}
          previewable={activeLanguage === 'markdown' && !imageTab}
          previewing={previewing}
          image={imageTab}
          change={changes.get(filePath)}
          onOpen={(path) => { void open(path) }}
          onTogglePreview={() => setPreviewing(value => !value)}
          onLanguage={changeLanguage}
          onError={onError}
        />
      )}
      {staleText !== undefined && filePath !== undefined && (
        <div className="dc-banner" role="status">
          <span>{baseName(filePath)} 同时被外部修改，本地有未保存编辑。</span>
          <span className="dc-spacer" />
          <button type="button" className="dc-iconbtn" onClick={() => setDiffPath(filePath)}>
            <Icon name="diff" />对比
          </button>
          <button
            type="button"
            className="dc-iconbtn"
            onClick={() => {
              const model = modelFor(filePath, '', languageOf(filePath))
              model.setValue(staleText)
              files.current.set(filePath, { version: '', saved: staleText })
              setStale((current) => {
                const next = { ...current }
                delete next[filePath]
                return next
              })
              dirtyStore.set((current) => {
                const next = new Set(current)
                next.delete(filePath)
                return next
              })
              onNotice('已载入磁盘版本，保存前请复核')
            }}
          >
            载入磁盘版本
          </button>
        </div>
      )}
      <div className="dc-editor-stack">
        <div ref={container} className="dc-editor" />
        {activeImage !== undefined && filePath !== undefined && (
          <div className="dc-image" data-dsh-coder-image="">
            <img src={activeImage} alt={baseName(filePath)} draggable={false} />
          </div>
        )}
        {previewing && filePath !== undefined && review === undefined && (
          <PreviewPane path={filePath} source={previewSource} onError={onError} />
        )}
        {filePath !== undefined && review !== undefined && (
          <ChangeReview
            key={`${filePath}#${review.version}`}
            path={filePath}
            local={bufferOf(filePath)}
            disk={persistedProposal.current.get(filePath)?.text ?? review.disk}
            onSettle={text => void settleReview(filePath, text)}
            onEdit={text => persistProposal(filePath, text)}
            onAcceptAll={text => acceptAll(filePath, text)}
            onRejectAll={() => rejectAll(filePath)}
          />
        )}
        {settingsTab && (
          <div className="dc-set-host">
            <SettingsDialog
              docked
              runtime={runtime}
              sessionId={sessionId}
              onClose={() => close(SETTINGS_TAB)}
              onOpenAgentSettings={() => {
                close(SETTINGS_TAB)
                runtime.chat.openSettings()
              }}
            />
          </div>
        )}
      </div>
      {filePath === undefined && !settingsTab && (
        <div className="dc-empty">
          <div className="dc-empty-title">{loading ? '正在载入…' : '没有打开的文件'}</div>
          <div>在左侧资源管理器选择文件，或按 <span className="dc-kbd">Cmd/Ctrl+S</span> 保存当前编辑。</div>
        </div>
      )}
      {diffPath !== undefined && (
        <DiffOverlay
          runtime={runtime}
          sessionId={sessionId}
          path={diffPath}
          local={modelFor(diffPath, files.current.get(diffPath)?.saved ?? '', languageOf(diffPath)).getValue()}
          onClose={() => setDiffPath(undefined)}
          onError={onError}
        />
      )}
    </div>
  )
}
