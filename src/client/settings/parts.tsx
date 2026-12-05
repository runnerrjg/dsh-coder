/** Small presentational pieces shared by the three Coder Settings tabs. */
import type { ChangeEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { Icon } from '../ui/Icon.tsx'
import type { IconName } from '../ui/Icon.tsx'

/** Search box pinned above a settings list. */
export function SearchField({ value, onChange, placeholder }: {
  readonly value: string
  readonly onChange: (next: string) => void
  readonly placeholder: string
}) {
  const onInput = (event: ChangeEvent<HTMLInputElement>): void => { onChange(event.target.value) }
  return (
    <div className="dc-set-search">
      <Icon name="search" size={13} />
      <input
        type="search"
        value={value}
        onChange={onInput}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
      />
      {value !== '' && (
        <button type="button" className="dc-set-search-clear" onClick={() => onChange('')} aria-label="清空搜索">
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  )
}

/** Connection state a list row paints. */
export type DotState = 'on' | 'off' | 'error' | 'busy'

/** Six-pixel state dot with a soft halo. */
export function StatusDot({ state, title }: { readonly state: DotState, readonly title?: string }) {
  return <span className="dc-set-dot" data-state={state} title={title} aria-label={title} />
}

/** Centered empty state with one primary action. */
export function EmptyState({ icon, title, detail, action }: {
  readonly icon: IconName
  readonly title: string
  readonly detail: string
  readonly action?: ReactNode
}) {
  return (
    <div className="dc-set-empty">
      <span className="dc-set-empty-icon"><Icon name={icon} size={22} /></span>
      <strong>{title}</strong>
      <p>{detail}</p>
      {action}
    </div>
  )
}

/** One labeled form row. */
export function Field({ label, hint, children }: {
  readonly label: string
  readonly hint?: string
  readonly children: ReactNode
}) {
  return (
    <label className="dc-set-field">
      <span className="dc-set-field-label">
        {label}
        {hint !== undefined && <span className="dc-set-field-hint">{hint}</span>}
      </span>
      {children}
    </label>
  )
}

/** Single-line input styled for the dialog. */
export function TextInput({ value, onChange, placeholder, monospace, disabled, onKeyDown }: {
  readonly value: string
  readonly onChange: (next: string) => void
  readonly placeholder?: string
  readonly monospace?: boolean
  readonly disabled?: boolean
  readonly onKeyDown?: (event: ReactKeyboardEvent<HTMLInputElement>) => void
}) {
  return (
    <input
      className="dc-set-input"
      data-mono={monospace === true}
      type="text"
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      spellCheck={false}
      onKeyDown={onKeyDown}
      onChange={event => onChange(event.target.value)}
    />
  )
}

/** Multi-line editor: plain text, or monospace for markdown/JSON. */
export function TextArea({ value, onChange, rows, monospace, readOnly, placeholder }: {
  readonly value: string
  readonly onChange?: (next: string) => void
  readonly rows?: number
  readonly monospace?: boolean
  readonly readOnly?: boolean
  readonly placeholder?: string
}) {
  return (
    <textarea
      className="dc-set-textarea"
      data-mono={monospace === true}
      value={value}
      rows={rows ?? 8}
      readOnly={readOnly}
      placeholder={placeholder}
      spellCheck={false}
      onChange={event => onChange?.(event.target.value)}
    />
  )
}

/** Inline warning/error strip inserted above a list or editor. */
export function Notice({ kind, text, onDismiss }: {
  readonly kind: 'info' | 'error' | 'warn'
  readonly text: string
  readonly onDismiss?: () => void
}) {
  return (
    <div className="dc-set-notice" data-kind={kind} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={kind === 'error' ? 'warning' : 'check'} size={12} />
      <span>{text}</span>
      {onDismiss !== undefined && (
        <button type="button" onClick={onDismiss} aria-label="关闭提示"><Icon name="close" size={11} /></button>
      )}
    </div>
  )
}

/** Confirmation strip shown in the editor footer before a destructive action. */
export function ConfirmInline({ text, confirmLabel, onConfirm, onCancel }: {
  readonly text: string
  readonly confirmLabel: string
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  return (
    <div className="dc-set-confirm" role="alertdialog" aria-label={text}>
      <span>{text}</span>
      <button type="button" className="dc-set-btn" data-danger="true" onClick={onConfirm}>{confirmLabel}</button>
      <button type="button" className="dc-set-btn" onClick={onCancel}>取消</button>
    </div>
  )
}

/** Compact switch used on list rows to enable or disable an entry. */
export function Toggle({ checked, onChange, label, disabled = false }: {
  readonly checked: boolean
  readonly onChange: () => void
  readonly label: string
  readonly disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="dc-set-toggle"
      data-on={checked}
      disabled={disabled}
      onClick={event => { event.stopPropagation(); onChange() }}
    >
      <span className="dc-set-toggle-knob" />
    </button>
  )
}

/** Footer action bar of an editor pane. */
export function EditorFooter({ children, note }: { readonly children: ReactNode, readonly note?: ReactNode }) {
  return (
    <div className="dc-set-footer">
      {note}
      <span className="dc-spacer" />
      {children}
    </div>
  )
}
