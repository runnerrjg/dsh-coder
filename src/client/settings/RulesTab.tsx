/**
 * Rules page of the coder settings surface.
 *
 * The list merges what dsh itself reads (user-global `AGENTS.md`, the project
 * `AGENTS.md` / `CLAUDE.md` chain and their `.local` overrides) with markdown
 * under `.dsh/rules` and `.dsh-coder/rules`. Only the latter two are writable.
 */
import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { CoderError } from '../services.ts'
import type { RuleScope, RuleView, SettingsClient } from './api.ts'
import {
  ConfirmInline, EditorFooter, EmptyState, Notice, SearchField, TextArea, TextInput,
} from './parts.tsx'

/** Props of the rules page. */
export interface RulesTabProps {
  readonly client: SettingsClient
  readonly sessionId: string
  readonly rules: readonly RuleView[]
  readonly onRefresh: () => Promise<void>
  readonly notify: (kind: 'info' | 'error', text: string) => void
}

/** Group order and captions of the rule list. */
const GROUPS: readonly { scope: RuleScope, title: string, hint: string }[] = [
  { scope: 'user-global', title: '用户级', hint: '~/.dsh/AGENTS.md' },
  { scope: 'agents-global', title: '用户级 · Agents', hint: '~/.agents/AGENTS.md' },
  { scope: 'project', title: '项目级', hint: '从项目根到工作区' },
  { scope: 'local', title: '本地覆盖', hint: '*.local.md，通常不入库' },
  { scope: 'dsh-rules', title: '.dsh/rules', hint: '可编辑' },
  { scope: 'coder-rules', title: 'Coder 规则', hint: '.dsh-coder/rules，可编辑' },
]

/** Seed text for a new coder rule. */
const TEMPLATE = (name: string): string => `# ${name}

- 这条规则适用于哪些文件或目录
- 必须遵守的约束
- 需要避免的做法
`

/** One rule row; the whole row opens the preview. */
function RuleRow({ rule, onSelect }: { readonly rule: RuleView, readonly onSelect: () => void }) {
  return (
    <button type="button" className="dc-set-row dc-set-row-single" onClick={onSelect}>
      <span className="dc-set-row-text">
        <span className="dc-set-row-title">{rule.label}</span>
        <span className="dc-set-row-sub">{rule.path}</span>
      </span>
      {rule.writable
        ? <span className="dc-set-badge" data-tone="writable">可编辑</span>
        : <span className="dc-set-lock"><Icon name="lock" size={11} />只读</span>}
      <Icon name="chevron-right" size={11} />
    </button>
  )
}

/** Rules page component. */
export function RulesTab({ client, sessionId, rules, onRefresh, notify }: RulesTabProps) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | undefined>(undefined)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [text, setText] = useState('')
  const [version, setVersion] = useState<string | null>(null)
  const [original, setOriginal] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const selectedRule = useMemo(() => rules.find(rule => rule.id === selected), [rules, selected])

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matches = (rule: RuleView): boolean => needle === '' || rule.label.toLowerCase().includes(needle)
      || rule.path.toLowerCase().includes(needle)
    return GROUPS
      .map(group => ({ ...group, rules: rules.filter(rule => rule.scope === group.scope && matches(rule)) }))
      .filter(group => group.rules.length > 0)
  }, [rules, query])

  useEffect(() => {
    if (selectedRule === undefined) return
    setError(undefined)
    setConfirmDelete(false)
    if (!selectedRule.writable) {
      setText(selectedRule.text ?? '')
      setOriginal(selectedRule.text ?? '')
      setVersion(null)
      return
    }
    let cancelled = false
    setBusy(true)
    void client.getRule(sessionId, selectedRule.path).then((loaded) => {
      if (cancelled) return
      setText(loaded.text)
      setOriginal(loaded.text)
      setVersion(loaded.version)
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(loadError instanceof CoderError ? loadError.message : String(loadError))
    }).finally(() => {
      if (!cancelled) setBusy(false)
    })
    return () => { cancelled = true }
  }, [client, sessionId, selectedRule])

  const closeEditor = (): void => {
    setCreating(false)
    setSelected(undefined)
    setError(undefined)
    setConfirmDelete(false)
  }

  const startCreate = (): void => {
    setCreating(true)
    setSelected(undefined)
    setNewName('')
    setText(TEMPLATE('新规则'))
    setOriginal(TEMPLATE('新规则'))
    setVersion(null)
    setError(undefined)
    setConfirmDelete(false)
  }

  const save = async (): Promise<void> => {
    if (creating) {
      const name = newName.trim()
      if (name === '') {
        setError('先给规则起一个名字')
        return
      }
      setBusy(true)
      try {
        const created = await client.createRule(sessionId, name, text)
        await onRefresh()
        setCreating(false)
        setSelected(created.path)
        notify('info', `已创建 ${created.path}`)
      } catch (saveError) {
        setError(saveError instanceof CoderError ? saveError.message : String(saveError))
      } finally {
        setBusy(false)
      }
      return
    }
    if (selectedRule === undefined || !selectedRule.writable) return
    setBusy(true)
    try {
      await client.writeRule(sessionId, selectedRule.path, text, version ?? undefined)
      await onRefresh()
      notify('info', `已保存 ${selectedRule.label}`)
    } catch (saveError) {
      setError(saveError instanceof CoderError ? saveError.message : String(saveError))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (selectedRule === undefined || !selectedRule.writable) return
    setBusy(true)
    try {
      await client.removeRule(sessionId, selectedRule.path)
      closeEditor()
      await onRefresh()
      notify('info', `已删除 ${selectedRule.label}`)
    } catch (removeError) {
      setError(removeError instanceof CoderError ? removeError.message : String(removeError))
    } finally {
      setBusy(false)
    }
  }

  const dirty = creating ? text !== TEMPLATE('新规则') || newName !== '' : selectedRule?.writable === true && text !== original
  const editing = creating || selectedRule !== undefined

  return (
    <div className="dc-set-page">
      <header className="dc-set-page-head">
        <div>
          <h3>规则</h3>
          <p>合并 AGENTS.md 指令链与 .dsh/rules；只有规则目录中的文件可以直接编辑。</p>
        </div>
        <div className="dc-set-page-actions">
          <button type="button" className="dc-set-btn" data-primary="true" onClick={startCreate}>
            <Icon name="plus" size={12} />新建
          </button>
        </div>
      </header>

      {editing
        ? (
          <div className="dc-set-subpage">
            <header className="dc-set-subhead">
              <button type="button" className="dc-set-back" aria-label="返回规则列表" onClick={closeEditor}>
                <Icon name="back" size={12} />
              </button>
              <div className="dc-set-subhead-text">
                <strong>{creating ? '新建 Coder 规则' : selectedRule?.label}</strong>
                <span>{creating ? '保存到 .dsh-coder/rules' : selectedRule?.path}</span>
              </div>
              {!creating && selectedRule !== undefined && (
                selectedRule.writable
                  ? <span className="dc-set-badge" data-tone="writable">可编辑</span>
                  : <span className="dc-set-badge">只读</span>
              )}
            </header>

            <div className="dc-set-form">
              {error !== undefined && <Notice kind="error" text={error} onDismiss={() => setError(undefined)} />}
              {creating && (
                <div className="dc-set-card dc-set-card-pad">
                  <label className="dc-set-field">
                    <span className="dc-set-field-label">文件名<span className="dc-set-field-hint">保存到 .dsh-coder/rules</span></span>
                    <TextInput value={newName} onChange={setNewName} placeholder="api-conventions" monospace />
                  </label>
                </div>
              )}
              {!creating && selectedRule?.error !== undefined && <Notice kind="warn" text={selectedRule.error} />}
              {!creating && selectedRule?.truncated === true && <Notice kind="warn" text="文件超过 256 KB，这里只展示开头部分。" />}
              {!creating && selectedRule?.writable === false && (
                <Notice kind="info" text="Agent 指令链在代码模式中只读；需要修改请直接用编辑器打开该文件。" />
              )}
              <div className="dc-set-card dc-set-card-pad">
                <TextArea
                  value={text}
                  onChange={creating || selectedRule?.writable === true ? setText : undefined}
                  readOnly={!creating && selectedRule?.writable === false}
                  rows={20}
                  monospace
                />
              </div>
            </div>

            <EditorFooter note={dirty ? <span className="dc-set-dirty">未保存</span> : undefined}>
              {!creating && selectedRule?.writable === true && (
                <button type="button" className="dc-set-btn" data-danger="true" onClick={() => setConfirmDelete(true)}>
                  <Icon name="trash" size={11} />删除
                </button>
              )}
              {(creating || selectedRule?.writable === true) && (
                <button type="button" className="dc-set-btn" data-primary="true" disabled={busy || !dirty} onClick={() => { void save() }}>
                  {busy ? '保存中…' : creating ? '创建' : '保存'}
                </button>
              )}
            </EditorFooter>
            {confirmDelete && selectedRule !== undefined && (
              <ConfirmInline
                text={`删除 ${selectedRule.label}？文件会从磁盘移除。`}
                confirmLabel="删除"
                onConfirm={() => { void remove() }}
                onCancel={() => setConfirmDelete(false)}
              />
            )}
          </div>
        )
        : (
          <>
            <div className="dc-set-toolbar">
              <SearchField value={query} onChange={setQuery} placeholder="搜索规则…" />
              <span className="dc-set-toolbar-hint">{rules.length} 条规则</span>
            </div>
            {rules.length === 0
              ? (
                <div className="dc-set-card">
                  <EmptyState
                    icon="rules"
                    title="没有找到规则"
                    detail="AGENTS.md 链和 .dsh/rules 都会出现在这里，只有后者可编辑。"
                    action={<button type="button" className="dc-set-btn" data-primary="true" onClick={startCreate}>新建 Coder 规则</button>}
                  />
                </div>
              )
              : grouped.length === 0
                ? <div className="dc-set-card"><p className="dc-set-list-empty">没有匹配的规则，换个关键词试试。</p></div>
                : grouped.map(group => (
                  <div className="dc-set-card" key={group.scope}>
                    <div className="dc-set-card-head">
                      <span>{group.title}</span>
                      <span className="dc-set-field-hint">{group.hint}</span>
                    </div>
                    <div className="dc-set-rows">
                      {group.rules.map(rule => (
                        <RuleRow key={rule.id} rule={rule} onSelect={() => { setCreating(false); setSelected(rule.id) }} />
                      ))}
                    </div>
                  </div>
                ))}
          </>
        )}
    </div>
  )
}
