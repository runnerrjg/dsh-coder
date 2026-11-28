/**
 * Formatting of an editor selection for the conversation composer.
 *
 * The composer stores the quote body (what the model eventually reads) and a
 * small summary (what the user sees). The summary's `label` becomes the chip,
 * so it carries the file name and line range the way the product cites code.
 */
import { baseName, languageOf } from '../store.ts'
import type { ChatFragment } from '../types.ts'

/** `12` for a single line, `12-18` for a range. */
export function fragmentRange(fragment: ChatFragment): string {
  return fragment.startLine === fragment.endLine
    ? String(fragment.startLine)
    : `${fragment.startLine}-${fragment.endLine}`
}

/** Chip label the composer shows, e.g. `DiffOverlay.tsx:36-45` or `explorer/`. */
export function fragmentLabel(fragment: ChatFragment): string {
  const name = baseName(fragment.path)
  // A folder has no line range, so the trailing slash is the chip's only hint.
  return fragment.kind === 'directory' ? `${name}/` : `${name}:${fragmentRange(fragment)}`
}

/** Quote body the sent message carries: path, line range, then the code. */
export function fragmentQuote(fragment: ChatFragment): string {
  const fence = '```'
  if (fragment.kind === 'directory') {
    return `Directory: ${fragment.path}\n${fence}\n${fragment.text}\n${fence}`
  }
  return `File: ${fragment.path}\nLines: ${fragmentRange(fragment)}\n`
    + `${fence}${languageOf(fragment.path)}\n${fragment.text}\n${fence}`
}
