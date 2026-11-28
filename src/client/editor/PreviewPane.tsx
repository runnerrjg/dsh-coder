/**
 * Rendered Markdown view of the active buffer.
 *
 * It overlays the editor instead of replacing it, so toggling back keeps the
 * Monaco instance, its model and the scroll position untouched.
 */
import { useMemo } from 'react'
import { renderMarkdown } from './markdown.ts'

/** Props of the preview surface. */
export interface PreviewPaneProps {
  /** Active file path; a change scrolls the preview back to its start. */
  readonly path: string
  /** Current buffer text, not the last saved copy. */
  readonly source: string
  onError(message: string): void
}

/**
 * Render the preview surface.
 * @param props - file path and the Markdown source to render.
 * @returns the scrollable preview.
 */
export function PreviewPane({ path, source, onError }: PreviewPaneProps) {
  const html = useMemo(() => {
    try {
      return renderMarkdown(source)
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error))
      return ''
    }
  }, [source, onError])

  return (
    <div className="dc-preview" data-dsh-coder-preview="">
      <div
        key={path}
        className="dc-preview-body"
        // The renderer escapes every source character itself, so only the tags
        // it emits can reach the DOM.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  )
}
