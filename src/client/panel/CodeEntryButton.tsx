/**
 * Entry that switches the main column into the code-mode workbench.
 *
 * It renders with the product's own `Button` atom and tooltip, and it is
 * registered into the Conversation header's utilities (top-right) once a Session
 * shows its title row. Blank Sessions hide that row, so they use the pinned
 * chrome entry instead.
 */
import { Button, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { Icon } from '../ui/Icon.tsx'

/** Injected face of the entry. */
export interface CodeEntryInjected {
  /** Show the workbench in the main column. */
  openCodeMode(): void
}

/**
 * Render the entry.
 * @param props.openCodeMode - layout action selecting the workbench panel.
 * @returns the entry button.
 */
export function CodeEntryButton({ openCodeMode }: CodeEntryInjected) {
  return (
    <Tooltip label="代码模式" side="bottom" delayMs={400}>
      <Button
        size="sm"
        variant="ghost"
        className="dc-entry"
        onClick={openCodeMode}
        title="打开代码模式"
        aria-label="打开代码模式"
        data-dsh-coder-entry=""
      >
        <Icon name="code" size={16} />
        <span className="dc-entry-label">Code</span>
      </Button>
    </Tooltip>
  )
}
