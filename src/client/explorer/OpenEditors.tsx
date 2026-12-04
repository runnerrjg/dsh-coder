/**
 * "Open Editors" section above the workspace tree, mirroring VS Code's
 * OpenEditorsView: a collapsible group listing every open tab with its
 * unsaved marker, a close action per row, and a close-all action on the header.
 *
 * Tabs come from the workspace's tab store and buffer state from the dirty store,
 * so the section stays in sync with the editor column without prop plumbing.
 */
import { useState } from 'react'
import { baseName, changesOf, dirName, dirtyTabsOf, editorBridgeOf, editorScopeOf, tabsOf, useStore } from '../store.ts'
import type { FileChangeKind } from '../store.ts'
import { FileIcon } from '../ui/FileIcon.tsx'
import { Icon } from '../ui/Icon.tsx'

/** Status letter of one decoration. */
const CHANGE_LETTER: Record<FileChangeKind, string> = { added: 'A', modified: 'M', deleted: 'D' }

/** Tooltip of one decoration. */
const CHANGE_LABEL: Record<FileChangeKind, string> = {
  added: '新增（未提交）',
  modified: '已修改（未提交）',
  deleted: '已删除（未提交）',
}

/** Props of the Open Editors section. */
export interface OpenEditorsProps {
  readonly sessionId: string
  /** Workspace root of the Session, which scopes the tab store. */
  readonly rootPath: string
}

/**
 * Render the Open Editors section.
 * @param props.sessionId - Session whose tabs are listed.
 * @returns the section, or nothing while no tab is open.
 */
export function OpenEditors({ sessionId, rootPath }: OpenEditorsProps) {
  const scope = editorScopeOf(sessionId, rootPath)
  const tabs = useStore(tabsOf(scope))
  const dirty = useStore(dirtyTabsOf(scope))
  const changes = useStore(changesOf(scope))
  const bridge = useStore(editorBridgeOf(scope))
  const [open, setOpen] = useState(true)
  if (tabs.paths.length === 0) return null

  return (
    <section className="dc-section" data-open={open} aria-label="打开的编辑器">
      <div className="dc-section-head">
        <button
          type="button"
          className="dc-section-twistie"
          aria-expanded={open}
          aria-label={open ? '折叠打开的编辑器' : '展开打开的编辑器'}
          onClick={() => setOpen(value => !value)}
        >
          <Icon name={open ? 'chevron' : 'chevron-right'} size={10} />
        </button>
        <span className="dc-section-title">打开的编辑器</span>
        <span className="dc-spacer" />
        <button
          type="button"
          className="dc-iconbtn"
          title="全部关闭"
          aria-label="全部关闭"
          onClick={() => bridge?.closeAll()}
        >
          <Icon name="close" size={12} />
        </button>
      </div>
      {open && (
        <div className="dc-section-body" role="group">
          {tabs.paths.map((path) => {
            const directory = dirName(path)
            const change = changes.get(path)
            return (
              <div
                key={path}
                role="treeitem"
                tabIndex={0}
                aria-selected={path === tabs.active}
                className="dc-row dc-row-editor"
                data-selected={path === tabs.active || undefined}
                title={path}
                onClick={() => bridge?.open(path)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    bridge?.open(path)
                  }
                }}
              >
                <span className="dc-twistie" />
                <FileIcon name={baseName(path)} kind="file" />
                <span className="dc-row-name" data-change={change}>{baseName(path)}</span>
                {directory !== '' && <span className="dc-row-desc">{directory}</span>}
                {change !== undefined && (
                  <span className="dc-row-change" data-kind={change} aria-label={CHANGE_LABEL[change]} title={CHANGE_LABEL[change]}>
                    {CHANGE_LETTER[change]}
                  </span>
                )}
                {dirty.has(path) && <span className="dc-row-dot" aria-label="未保存" />}
                <button
                  type="button"
                  className="dc-row-close"
                  aria-label={`关闭 ${baseName(path)}`}
                  title="关闭"
                  onClick={(event) => {
                    event.stopPropagation()
                    bridge?.close(path)
                  }}
                >
                  <Icon name="close" size={11} />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
