/**
 * Code entry pinned to the window chrome.
 *
 * The Conversation header owns a utilities seat, but a blank Session hides that
 * row and global panels (the plugin manager, settings pages and friends) never
 * render a Conversation at all, so the workbench would be unreachable from
 * them. This entry rides the frame's `shell.overlay` layer at the window's
 * top-right corner instead, level with the header's own controls.
 *
 * It only shows where the header seat cannot: CSS reveals it whenever a
 * Conversation header is present without the utilities entry, or a global panel
 * owns the main column, and hides it again once the workbench itself (which has
 * its own "Agent" action) takes the main column.
 */
import type { ReactNode } from 'react'
import { Icon } from '../ui/Icon.tsx'

/** Injected face of the pinned entry. */
export interface ShellCodeEntryInjected {
  /** Show the workbench in the main column. */
  openCodeMode(): void
}

/**
 * Render the pinned entry.
 * @param props.openCodeMode - layout action selecting the workbench panel.
 * @returns the chrome button.
 */
export function ShellCodeEntry({ openCodeMode }: ShellCodeEntryInjected): ReactNode {
  return (
    <button
      type="button"
      className="dc-shell-entry"
      data-dsh-coder-shell-entry=""
      onClick={openCodeMode}
      title="打开代码模式"
      aria-label="打开代码模式"
    >
      <Icon name="code" size={13} />
      <span>Code</span>
    </button>
  )
}
