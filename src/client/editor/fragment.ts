/**
 * Formatting of an editor selection for the conversation composer.
 *
 * The composer stores the quote body (what the model eventually reads) and a
 * small summary (what the user sees). The summary's `label` becomes the chip,
 * so it stays one short file name, the way a reference chip looks; the path and
 * range live in the summary's popover lines.
 */
import { baseName, languageOf } from '../store.ts'
import type { ChatFragment } from '../types.ts'

/** `12` for a single line, `12-18` for a range. */
export function fragmentRange(fragment: ChatFragment): string {
  return fragment.startLine === fragment.endLine
    ? String(fragment.startLine)
    : `${fragment.startLine}-${fragment.endLine}`
}

/** Chip label the composer shows, e.g. `DiffOverlay.tsx` or `explorer/`. */
export function fragmentLabel(fragment: ChatFragment): string {
  const name = baseName(fragment.path)
  // A folder has no line range, so the trailing slash is the chip's only hint;
  // a selection's range travels in the summary's detail line, shown on hover.
  return fragment.kind === 'directory' ? `${name}/` : name
}

/**
 * `@path` mention of one fragment, in the composer's file-reference grammar.
 *
 * A mention is a path, not a payload: the model reads the file with its own
 * tools, so the composer shows a compact chip instead of pasted code. Paths
 * with whitespace use the quoted form; a path the grammar cannot represent
 * (control characters or an embedded quote) returns undefined.
 * @param fragment - file selection or folder.
 * @returns the mention text, or undefined when it cannot be spelled safely.
 */
export function fragmentMention(fragment: ChatFragment): string | undefined {
  const path = fragment.kind === 'directory' ? `${fragment.path}/` : fragment.path
  if (/[\u0000-\u001f\u007f-\u009f"]/u.test(path)) return undefined
  return /\s/u.test(path) ? `@"${path}"` : `@${path}`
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
