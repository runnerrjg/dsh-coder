/**
 * Side-by-side review of one file: the buffer this editor holds against the
 * version currently on disk. Monaco's diff editor does the computation in its
 * worker, so large files stay responsive.
 */
import { useEffect, useRef, useState } from 'react'
import type { CoderRuntime } from '../services.ts'
import { CoderError } from '../services.ts'
import { baseName, languageOf } from '../store.ts'
import { createDiffEditor, modelFor } from './monaco.ts'
import { Icon } from '../ui/Icon.tsx'

/** Props of the diff overlay. */
export interface DiffOverlayProps {
  readonly runtime: CoderRuntime
  readonly sessionId: string
  readonly path: string
  readonly local: string
  onClose(): void
  onError(message: string): void
}

/** Full-area diff view over the editor column. */
export function DiffOverlay({ runtime, sessionId, path, local, onClose, onError }: DiffOverlayProps) {
  const container = useRef<HTMLDivElement | null>(null)
  const [disk, setDisk] = useState<string | undefined>(undefined)
  const [failed, setFailed] = useState<string | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const file = await runtime.files.read(sessionId, path)
        if (!cancelled) setDisk(file.text)
      } catch (error) {
        const message = error instanceof CoderError ? error.message : String(error)
        if (!cancelled) setFailed(message)
        onError(message)
      }
    })()
    return () => { cancelled = true }
  }, [runtime, sessionId, path, onError])

  useEffect(() => {
    if (container.current === null || disk === undefined) return
    const editor = createDiffEditor(container.current)
    const language = languageOf(path)
    const original = modelFor(`${path}#disk`, disk, language)
    const modified = modelFor(`${path}#local`, local, language)
    editor.setModel({ original, modified })
    return () => {
      editor.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [disk, local, path])

  return (
    <div className="dc-overlay" role="dialog" aria-label={`${baseName(path)} 差异`}>
      <div className="dc-overlay-head">
        <Icon name="diff" />
        <span>{baseName(path)} · 磁盘最新 ↔ 编辑器内容</span>
        <span className="dc-spacer" />
        {disk === undefined && failed === undefined && <span>载入磁盘版本…</span>}
        {failed !== undefined && <span className="dc-status-warn">{failed}</span>}
        <button type="button" className="dc-iconbtn" onClick={onClose} aria-label="关闭对比">
          <Icon name="close" />
        </button>
      </div>
      <div className="dc-overlay-body">
        <div ref={container} className="dc-editor" />
      </div>
    </div>
  )
}
