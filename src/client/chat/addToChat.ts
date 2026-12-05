/**
 * How one fragment from the workbench reaches the composer.
 *
 * "Add to conversation" on a file or folder is a *mention*, not a quote: the
 * model reads the path with its own tools, so the message only has to name it.
 * The composer's `@path` chip is that shape, and it is what the transcript
 * renders as a file or folder reference once the message is sent.
 *
 * Older clients (0.2.2) expose no chip insertion at all. There the same mention
 * is typed into the draft instead: quoting the path would send a `Directory: …`
 * block into the transcript, which says nothing the mention does not and reads
 * as a broken paste. Only an editor selection keeps the quote — its code has to
 * travel with the message, and a quote is the one shape that carries it.
 */
import type { ChatFragment, SessionInputLike } from '../types.ts'
import { fragmentLabel, fragmentMention, fragmentQuote, fragmentRange } from '../editor/fragment.ts'

/**
 * Insert one fragment into a Session's composer.
 * @param input - the Session's composer face.
 * @param fragment - what the explorer or editor handed over.
 * @returns whether the composer accepted it.
 */
export function insertFragment(input: SessionInputLike, fragment: ChatFragment): boolean {
  const mention = fragmentMention(fragment)
  if (fragment.mode === 'reference') {
    if (mention === undefined) {
      // The path cannot be spelled as a mention (control characters or a quote
      // inside it), and quoting it instead would put a path block in the message.
      input.notify?.('error', `路径无法作为引用插入：${fragment.path}`)
      return false
    }
    if (input.addReferences !== undefined && (input.canInsertReferences?.() ?? true)) {
      const accepted = input.addReferences([{
        source: 'reference',
        ref: mention,
        label: fragmentLabel(fragment),
        appearance: fragment.kind === 'directory' ? 'folder' : 'file',
        clipboardText: mention,
      }])
      if (accepted) {
        input.focus()
        return true
      }
    }
    if (insertMention(input, mention)) {
      input.focus()
      return true
    }
    // Nothing was inserted, so say so: a silent no-op under a menu item reads as
    // a broken gesture, and a quote would put an unrequested block in the message.
    input.notify?.('error', `无法插入引用，请在输入框中输入 @ 选择 ${fragment.path}`)
    return false
  }

  const accepted = input.insertQuote(fragmentQuote(fragment), {
    label: fragmentLabel(fragment),
    title: fragment.path,
    // Only a real selection has a line range: a folder has none, so the popover
    // must not be handed the placeholder `1-1` and show a lone "1".
    ...(fragment.kind === 'directory' ? {} : { detail: fragmentRange(fragment) }),
    body: '',
  })
  if (!accepted) return false
  input.focus()
  return true
}

/**
 * Type one `@path` mention into an empty draft.
 *
 * `setDraft` replaces the whole document, so it is only safe while the composer
 * is empty and idle: a half-written message, a pending quote, or a `/` command
 * would lose its shape. Those states keep the notice instead.
 * @param input - the Session's composer face.
 * @param mention - `@`-prefixed path, already spelled safely.
 * @returns whether the mention landed.
 */
function insertMention(input: SessionInputLike, mention: string): boolean {
  const state = input.state
  const setDraft = input.setDraft
  if (state === undefined || setDraft === undefined) return false
  const snapshot = state.getSnapshot()
  if (snapshot.phase !== undefined && snapshot.phase !== 'plain') return false
  if (snapshot.draft.trim() !== '') return false
  try {
    setDraft(`${mention} `)
  } catch (_readOnly) {
    return false
  }
  return true
}
