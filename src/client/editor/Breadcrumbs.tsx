/**
 * Breadcrumbs row under the tab strip.
 *
 * Every segment opens a picker over its own directory, so the row doubles as a
 * quick file switcher without going back to the explorer. The right side
 * carries the view actions of the reference IDE: the Markdown preview toggle
 * and the active language mode.
 */
import { useEffect, useState } from 'react'
import type { CoderRuntime } from '../services.ts'
import { CoderError } from '../services.ts'
import type { DirectoryEntry } from '../types.ts'
import { entryType } from '../types.ts'
import type { FileChangeKind } from '../store.ts'
import { Icon } from '../ui/Icon.tsx'
import { EDITOR_LANGUAGES, languageLabel } from './languages.ts'

/** One open segment picker: which crumb, its directory, the directory shown. */
interface CrumbMenu {
  readonly index: number
  readonly base: string
  readonly dir: string
}

/** Props of the breadcrumbs row. */
export interface BreadcrumbsProps {
  readonly runtime: CoderRuntime
  readonly sessionId: string
  readonly path: string
  readonly language: string
  /** Whether the file can be previewed (Markdown today). */
  readonly previewable: boolean
  readonly previewing: boolean
  /** The tab paints a picture, so the language of a text buffer does not apply. */
  readonly image?: boolean
  /** Working-tree decoration of the active file, mirroring the tab strip. */
  readonly change?: FileChangeKind | undefined
  onOpen(path: string): void
  onTogglePreview(): void
  onLanguage(language: string): void
  onError(message: string): void
}

/** Join one listing directory with a child name. */
function joinPath(dir: string, name: string): string {
  return dir === '.' || dir === '' ? name : `${dir}/${name}`
}

/** Directories first, then files, each sorted by name. */
function orderEntries(entries: readonly DirectoryEntry[]): readonly DirectoryEntry[] {
  const weight = (entry: DirectoryEntry): number => (entryType(entry) === 'directory' ? 0 : 1)
  return [...entries].sort((left, right) => weight(left) - weight(right) || left.name.localeCompare(right.name))
}

/**
 * Render the breadcrumbs row for one active file.
 * @param props - active path, language, preview state and the actions.
 * @returns the row, or nothing while no file is active.
 */
export function Breadcrumbs(props: BreadcrumbsProps) {
  const {
    runtime, sessionId, path, language, previewable, previewing, image = false, change, onOpen, onTogglePreview, onLanguage, onError,
  } = props
  const [menu, setMenu] = useState<CrumbMenu | null>(null)
  const [entries, setEntries] = useState<readonly DirectoryEntry[] | null>(null)
  const [languageOpen, setLanguageOpen] = useState(false)

  const segments = path.split('/').filter(Boolean)

  // Load the directory behind the open picker; drilling replaces it.
  useEffect(() => {
    if (menu === null) return
    let live = true
    setEntries(null)
    void (async () => {
      try {
        const result = await runtime.files.list(sessionId, menu.dir === '' ? '.' : menu.dir)
        if (live) setEntries(orderEntries(result.entries))
      } catch (error) {
        if (!live) return
        onError(error instanceof CoderError ? error.message : String(error))
        setMenu(null)
      }
    })()
    return () => { live = false }
  }, [menu, runtime, sessionId, onError])

  // A click anywhere else, or Escape, dismisses whichever menu is open. The
  // bar's own buttons toggle their menu, so presses inside it are left alone.
  useEffect(() => {
    if (menu === null && !languageOpen) return
    const close = (): void => { setMenu(null); setLanguageOpen(false) }
    const onDown = (event: MouseEvent): void => {
      const target = event.target
      if (target instanceof Element && target.closest('.dc-breadcrumbs') !== null) return
      close()
    }
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') close() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [menu, languageOpen])

  const picker = menu === null ? null : (
    <div className="dc-crumb-menu" role="menu" onMouseDown={event => event.stopPropagation()}>
      {menu.dir !== menu.base && (
        <button
          type="button"
          className="dc-crumb-row"
          onClick={() => setMenu({ index: menu.index, base: menu.base, dir: parentOf(menu.dir, menu.base) })}
        >
          <Icon name="back" size={12} />上一级
        </button>
      )}
      {entries === null && <div className="dc-crumb-empty">正在载入…</div>}
      {entries !== null && entries.length === 0 && <div className="dc-crumb-empty">空目录</div>}
      {entries?.map((entry) => {
        const directory = entryType(entry) === 'directory'
        const child = joinPath(menu.dir, entry.name)
        return (
          <button
            key={entry.name}
            type="button"
            role="menuitem"
            className="dc-crumb-row"
            data-current={child === path || undefined}
            onClick={() => {
              if (directory) {
                setMenu({ index: menu.index, base: menu.base, dir: child })
                return
              }
              setMenu(null)
              onOpen(child)
            }}
          >
            <Icon name={directory ? 'folder' : 'file'} size={12} />
            <span className="dc-crumb-row-name">{entry.name}</span>
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="dc-breadcrumbs">
      <div className="dc-crumb-list">
        {segments.map((segment, index) => {
          const isLast = index === segments.length - 1
          const own = segments.slice(0, index + 1).join('/')
          const base = isLast ? segments.slice(0, -1).join('/') : own
          const open = menu?.index === index
          return (
            <span key={`${segment}-${index}`} className="dc-crumb-wrap">
              {index > 0 && <span className="dc-crumb-sep" aria-hidden="true">›</span>}
              <button
                type="button"
                className="dc-crumb-item"
                data-current={isLast || undefined}
                data-change={isLast ? change : undefined}
                aria-haspopup="menu"
                aria-expanded={open}
                title={own}
                onClick={() => {
                  setLanguageOpen(false)
                  setMenu(open ? null : { index, base, dir: base })
                }}
              >
                {segment}
              </button>
              {open && picker}
            </span>
          )
        })}
      </div>
      <span className="dc-spacer" />
      {previewable && (
        <button
          type="button"
          className="dc-iconbtn"
          data-active={previewing || undefined}
          aria-pressed={previewing}
          title={previewing ? '返回源码' : '预览 Markdown'}
          onClick={onTogglePreview}
        >
          <Icon name="eye" />
          <span>{previewing ? '源码' : '预览'}</span>
        </button>
      )}
      {!image && (
        <span className="dc-lang">
          <button
            type="button"
            className="dc-iconbtn"
            aria-haspopup="menu"
            aria-expanded={languageOpen}
            title="更改语言模式"
            onClick={() => { setMenu(null); setLanguageOpen(value => !value) }}
          >
            {languageLabel(language)}
          </button>
          {languageOpen && (
            <div className="dc-menu dc-lang-menu" role="menu" onMouseDown={event => event.stopPropagation()}>
              {EDITOR_LANGUAGES.map(id => (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={id === language}
                  className="dc-menu-item"
                  onClick={() => { onLanguage(id); setLanguageOpen(false) }}
                >
                  <span className="dc-menu-check">{id === language && <Icon name="check" size={11} />}</span>
                  {languageLabel(id)}
                </button>
              ))}
            </div>
          )}
        </span>
      )}
    </div>
  )
}

/**
 * Parent directory of a picker directory, stopping at the segment's own folder.
 * @param dir - directory currently shown.
 * @param base - directory the picker opened on.
 * @returns the parent, or `base` when already there.
 */
function parentOf(dir: string, base: string): string {
  if (dir === base || dir === '') return base
  const cut = dir.lastIndexOf('/')
  const parent = cut < 0 ? '' : dir.slice(0, cut)
  return parent.length < base.length ? base : parent
}
