/**
 * Review of an agent write, shown in place of the editor's own content.
 *
 * The file on disk already carries the agent's edit, while the buffer still
 * holds what the user last saw. The diff runs inline (one column) and every
 * changed hunk carries its own accept action, so a review can take one change
 * without taking the rest; the whole file can be accepted or reverted instead.
 */
import { useEffect, useRef, useState } from 'react'
import { baseName, languageOf } from '../store.ts'
import { createDiffEditor, modelFor, monaco } from './monaco.ts'
import { Icon } from '../ui/Icon.tsx'

/** Props of the review overlay. */
export interface ChangeReviewProps {
  /** Workspace-relative path of the file under review. */
  readonly path: string
  /** Text the editor buffer holds; accepting a hunk merges into this. */
  readonly local: string
  /** Text the agent wrote to disk. */
  readonly disk: string
  /** Merge one hunk of `disk` into `local` and hand the result back. */
  onAccept(change: monaco.editor.ILineChange): void
  /** Take the whole disk version. */
  onAcceptAll(): void
  /** Drop the agent's edit and put the buffer back on disk. */
  onRejectAll(): void
}

/**
 * Apply one diff hunk to the buffer.
 *
 * Monaco encodes a pure insertion with an empty original range
 * (`originalEndLineNumber === 0`, `originalStartLineNumber` = the line before
 * the insert) and a pure deletion with an empty modified range, so both cases
 * reduce to a line splice.
 * @param local - buffer text the hunk applies to.
 * @param disk - text the modified side of the hunk comes from.
 * @param change - one line change of the diff.
 * @returns the buffer with that hunk taken from `disk`.
 */
export function mergeHunk(local: string, disk: string, change: monaco.editor.ILineChange): string {
  const localLines = local.split('\n')
  const diskLines = disk.split('\n')
  const insertion = change.originalEndLineNumber === 0
  const insertAt = insertion ? change.originalStartLineNumber : change.originalStartLineNumber - 1
  const removeTo = insertion ? change.originalStartLineNumber : change.originalEndLineNumber
  const taken = change.modifiedEndLineNumber === 0
    ? []
    : diskLines.slice(change.modifiedStartLineNumber - 1, change.modifiedEndLineNumber)
  return [...localLines.slice(0, insertAt), ...taken, ...localLines.slice(removeTo)].join('\n')
}

/** Height of one accept action above its hunk, in px. */
const ZONE_HEIGHT = 26

/** Full-area review surface over the editor column. */
export function ChangeReview({ path, local, disk, onAccept, onAcceptAll, onRejectAll }: ChangeReviewProps) {
  const container = useRef<HTMLDivElement | null>(null)
  const zones = useRef<string[]>([])
  const [count, setCount] = useState<number | undefined>(undefined)
  // The accept callback changes with every parent render; the editor must not.
  const accept = useRef(onAccept)
  accept.current = onAccept

  useEffect(() => {
    const element = container.current
    if (element === null) return
    const editor = createDiffEditor(element, true)
    const language = languageOf(path)
    const original = modelFor(`${path}#review-buffer`, local, language)
    const modified = modelFor(`${path}#review-disk`, disk, language)
    editor.setModel({ original, modified })
    const modifiedEditor = editor.getModifiedEditor()
    const refresh = (): void => {
      const changes = editor.getLineChanges() ?? []
      setCount(changes.length)
      modifiedEditor.changeViewZones((accessor) => {
        for (const id of zones.current) accessor.removeZone(id)
        zones.current = []
        for (const change of changes) {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'dc-review-zone'
          button.textContent = '接受此修改'
          button.addEventListener('click', () => accept.current(change))
          zones.current.push(accessor.addZone({
            afterLineNumber: Math.max(0, change.modifiedStartLineNumber - 1),
            heightInPx: ZONE_HEIGHT,
            domNode: button,
          }))
        }
      })
    }
    // The diff lands asynchronously; the first pass may report no changes yet.
    const subscription = editor.onDidUpdateDiff(refresh)
    refresh()
    return () => {
      subscription.dispose()
      editor.dispose()
      original.dispose()
      modified.dispose()
      zones.current = []
    }
  }, [path, local, disk])

  return (
    <div className="dc-overlay dc-review" role="dialog" aria-label={`${baseName(path)} 修改审阅`}>
      <div className="dc-overlay-head">
        <Icon name="diff" />
        <span className="dc-review-title">{baseName(path)} · Agent 修改</span>
        <span className="dc-review-count">
          {count === undefined ? '正在计算差异…' : `${count} 处修改待确认`}
        </span>
        <span className="dc-spacer" />
        <button
          type="button"
          className="dc-iconbtn"
          data-primary="true"
          onClick={onAcceptAll}
          title="接受这个文件的全部修改"
        >
          全部接受
        </button>
        <button
          type="button"
          className="dc-iconbtn"
          onClick={onRejectAll}
          title="丢弃 Agent 对这个文件的修改，恢复原有内容"
        >
          放弃全部
        </button>
      </div>
      <div className="dc-overlay-body">
        <div ref={container} className="dc-editor" />
      </div>
    </div>
  )
}
