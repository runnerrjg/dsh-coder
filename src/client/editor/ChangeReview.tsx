/**
 * Review of an agent write, shown in place of the editor's own content.
 *
 * The file on disk already carries the agent's edit, while the buffer still
 * holds what the user last saw. The diff runs inline (one column); hovering a
 * changed region reveals a Keep/Undo pair, the way an inline AI edit is decided
 * in place. Keeping one hunk folds it into the accepted baseline, undoing it
 * puts the buffer's lines back into the proposal, and either way that hunk
 * leaves the diff. The file is written once, when no hunk is left, so a partial
 * review never leaves a half-saved file behind.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { baseName, languageOf } from '../store.ts'
import { createDiffEditor, modelFor, monaco } from './monaco.ts'
import { Icon } from '../ui/Icon.tsx'

/** Props of the review overlay. */
export interface ChangeReviewProps {
  /** Workspace-relative path of the file under review. */
  readonly path: string
  /** Text the editor buffer holds; the review starts from it. */
  readonly local: string
  /** Text the agent wrote to disk. */
  readonly disk: string
  /** Hand back the file text every decision produced, once all are decided. */
  onSettle(text: string): void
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

/**
 * Undo one hunk: put the buffer's lines back where the proposal has its own.
 *
 * The mirror image of {@link mergeHunk} — the hunk's modified range is replaced
 * with the original range, so the two sides agree on it again.
 * @param modified - proposal text the review currently shows.
 * @param original - accepted baseline the proposal is compared against.
 * @param change - one line change of the diff.
 * @returns the proposal with that hunk reverted to the buffer.
 */
export function revertHunk(modified: string, original: string, change: monaco.editor.ILineChange): string {
  const modifiedLines = modified.split('\n')
  const originalLines = original.split('\n')
  const deletion = change.modifiedEndLineNumber === 0
  const insertAt = deletion ? change.modifiedStartLineNumber : change.modifiedStartLineNumber - 1
  const removeTo = deletion ? change.modifiedStartLineNumber : change.modifiedEndLineNumber
  const taken = change.originalEndLineNumber === 0
    ? []
    : originalLines.slice(change.originalStartLineNumber - 1, change.originalEndLineNumber)
  return [...modifiedLines.slice(0, insertAt), ...taken, ...modifiedLines.slice(removeTo)].join('\n')
}

/** Full-area review surface over the editor column. */
export function ChangeReview({ path, local, disk, onSettle, onAcceptAll, onRejectAll }: ChangeReviewProps) {
  const container = useRef<HTMLDivElement | null>(null)
  const [count, setCount] = useState<number | undefined>(undefined)
  const [visible, setVisible] = useState(false)
  // The hunk the floating pair acts on: the one under the pointer, or the first
  // one left when the pointer has not picked a hunk yet.
  const target = useRef<monaco.editor.ILineChange | undefined>(undefined)
  const decide = useRef<(kind: 'keep' | 'undo') => void>(() => {})
  const settle = useRef(onSettle)
  settle.current = onSettle

  // The diff is built once per review; decisions move the two sides towards
  // each other instead of rebuilding the editor, so hover targets stay stable.
  useEffect(() => {
    const element = container.current
    if (element === null) return
    const editor = createDiffEditor(element, true)
    const language = languageOf(path)
    const original = modelFor(`${path}#review-buffer`, local, language)
    const modified = modelFor(`${path}#review-disk`, disk, language)
    editor.setModel({ original, modified })
    const modifiedEditor = editor.getModifiedEditor()
    let pending: monaco.editor.ILineChange[] = []
    let decided = false
    let settled = false

    const refresh = (): void => {
      pending = editor.getLineChanges() ?? []
      setCount(pending.length)
      if (pending.length === 0) {
        // A decision has been taken and no hunk is left: the proposal is the
        // file's final text, whatever mix of kept and undone hunks it holds.
        if (decided && !settled) {
          settled = true
          settle.current(modified.getValue())
        }
        return
      }
      if (target.current === undefined || !pending.includes(target.current)) target.current = pending[0]
    }

    const apply = (kind: 'keep' | 'undo'): void => {
      const change = target.current
      if (change === undefined) return
      decided = true
      setVisible(false)
      target.current = undefined
      if (kind === 'keep') {
        // The hunk joins the accepted baseline, so both sides agree on it.
        original.setValue(mergeHunk(original.getValue(), modified.getValue(), change))
      } else {
        // The proposal takes the buffer's lines back, so the hunk disappears.
        modified.setValue(revertHunk(modified.getValue(), original.getValue(), change))
      }
      // Monaco recomputes the diff off the model change; read it once the edit
      // has landed instead of waiting only for the next diff event.
      queueMicrotask(refresh)
    }
    decide.current = apply

    const pickHunk = (line: number): monaco.editor.ILineChange | undefined => pending.find(change => change.modifiedEndLineNumber === 0
      ? line === change.modifiedStartLineNumber
      : line >= change.modifiedStartLineNumber && line <= change.modifiedEndLineNumber)

    const subscription = editor.onDidUpdateDiff(refresh)
    // The modified editor is where the agent's lines live; hovering them is the
    // gesture that reveals the decision. The hooks are optional so a test double
    // without mouse plumbing still drives the pair directly.
    const moveSubscription = modifiedEditor.onMouseMove?.((event) => {
      const line = event.target.position?.lineNumber
      if (line === undefined) return
      const hit = pickHunk(line)
      if (hit === undefined) return
      target.current = hit
      setVisible(true)
    })
    refresh()
    return () => {
      subscription.dispose()
      moveSubscription?.dispose()
      editor.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [path, local, disk])

  const hide = useCallback(() => {
    setVisible(false)
    target.current = undefined
  }, [])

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
      <div className="dc-overlay-body" onMouseLeave={hide}>
        <div ref={container} className="dc-editor" />
        <div
          className="dc-review-actions"
          data-visible={visible}
          onMouseEnter={() => setVisible(true)}
        >
          <button
            type="button"
            className="dc-review-action"
            data-kind="keep"
            title="保留这处修改"
            onClick={() => decide.current('keep')}
          >
            保留
          </button>
          <button
            type="button"
            className="dc-review-action"
            data-kind="undo"
            title="撤销这处修改"
            onClick={() => decide.current('undo')}
          >
            撤销
          </button>
        </div>
      </div>
    </div>
  )
}
