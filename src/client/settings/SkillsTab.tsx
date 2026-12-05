/**
 * Skills page of the coder settings surface.
 *
 * Skills are plain `SKILL.md` folders under `<workspace>/.dsh-coder/skills`.
 * The Agent mode reads `.dsh/skills` and the user catalog, so a skill written
 * here never reaches the plain conversation.
 */
import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { CoderError } from '../services.ts'
import type { CoderSettings, SettingsClient, SkillDocument, SkillView } from './api.ts'
import {
  ConfirmInline, EditorFooter, EmptyState, Notice, SearchField, StatusDot, TextArea, TextInput, Toggle,
} from './parts.tsx'

/** Props of the skills page. */
export interface SkillsTabProps {
  readonly client: SettingsClient
  readonly sessionId: string
  readonly settings: CoderSettings
  readonly skills: readonly SkillView[]
  readonly onSave: (next: CoderSettings) => Promise<boolean>
  readonly onRefresh: () => Promise<void>
  /** Switch the rail to the skill catalog. */
  readonly onOpenMarket: () => void
  readonly notify: (kind: 'info' | 'error', text: string) => void
}

/** Body a new skill starts from, so the editor opens on a valid document. */
const TEMPLATE = (name: string): string => `---
name: ${name}
description: 一句话说明这个技能解决什么问题
whenToUse: 什么时候应该使用这个技能
---

# ${name}

1. 先说明需要收集的上下文。
2. 再列出可复用的命令与检查项。

## 输出

- 关键结论
- 需要人工确认的风险
`

/** One skill row: the title opens the editor, the switch toggles it. */
function SkillRow({ skill, onSelect, onToggle }: {
  readonly skill: SkillView
  readonly onSelect: () => void
  readonly onToggle: () => void
}) {
  return (
    <div className="dc-set-row">
      <button type="button" className="dc-set-row-main" onClick={onSelect}>
        <StatusDot state={skill.enabled ? 'on' : 'off'} title={skill.enabled ? '已启用' : '已停用'} />
        <span className="dc-set-row-text">
          <span className="dc-set-row-title">{skill.title}</span>
          <span className="dc-set-row-sub">{skill.description === '' ? skill.name : skill.description}</span>
        </span>
        <Icon name="chevron-right" size={11} />
      </button>
      <Toggle checked={skill.enabled} label={skill.enabled ? `停用 ${skill.name}` : `启用 ${skill.name}`} onChange={onToggle} />
    </div>
  )
}

/** Skills page component. */
export function SkillsTab({
  client, sessionId, settings, skills, onSave, onRefresh, onOpenMarket, notify,
}: SkillsTabProps) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | undefined>(undefined)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [doc, setDoc] = useState<SkillDocument | undefined>(undefined)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return skills
    return skills.filter(skill => skill.title.toLowerCase().includes(needle)
      || skill.name.toLowerCase().includes(needle)
      || skill.description.toLowerCase().includes(needle))
  }, [skills, query])

  useEffect(() => {
    if (selected === undefined) return
    let cancelled = false
    setError(undefined)
    setBusy(true)
    void client.getSkill(sessionId, selected).then((loaded) => {
      if (cancelled) return
      setDoc(loaded)
      setText(loaded.text)
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(loadError instanceof CoderError ? loadError.message : String(loadError))
    }).finally(() => {
      if (!cancelled) setBusy(false)
    })
    return () => { cancelled = true }
  }, [client, sessionId, selected])

  const closeEditor = (): void => {
    setCreating(false)
    setSelected(undefined)
    setDoc(undefined)
    setError(undefined)
    setConfirmDelete(false)
  }

  const startCreate = (): void => {
    setCreating(true)
    setSelected(undefined)
    setDoc(undefined)
    setName('')
    setText(TEMPLATE('新技能'))
    setError(undefined)
    setConfirmDelete(false)
  }

  const save = async (): Promise<void> => {
    const target = creating ? name.trim() : selected
    if (target === undefined || target === '') {
      setError('先给技能起一个名字')
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const result = await client.saveSkill(sessionId, target, text, creating ? undefined : doc?.version)
      setCreating(false)
      setSelected(result.name)
      setDoc({ name: result.name, title: target, description: '', path: result.path, text, version: result.version })
      await onRefresh()
      notify('info', `已保存技能 ${target}`)
    } catch (saveError) {
      setError(saveError instanceof CoderError ? saveError.message : String(saveError))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    const target = selected
    if (target === undefined) return
    setBusy(true)
    try {
      await client.removeSkill(sessionId, target)
      closeEditor()
      await onRefresh()
      notify('info', `已删除技能 ${target}`)
    } catch (removeError) {
      setError(removeError instanceof CoderError ? removeError.message : String(removeError))
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (skill: SkillView): Promise<void> => {
    await onSave({
      ...settings,
      skills: { enabled: { ...settings.skills.enabled, [skill.name]: !skill.enabled } },
    })
    await onRefresh()
  }

  const dirty = creating ? text !== TEMPLATE('新技能') || name !== '' : doc !== undefined && text !== doc.text
  const editing = creating || selected !== undefined

  return (
    <div className="dc-set-page">
      <header className="dc-set-page-head">
        <div>
          <h3>技能</h3>
          <p>带 frontmatter 的 SKILL.md，用来固化重复的代码工作流；保存在 .dsh-coder/skills。</p>
        </div>
        <div className="dc-set-page-actions">
          <button type="button" className="dc-set-btn" onClick={onOpenMarket}>
            <Icon name="sparkle" size={12} />浏览市场
          </button>
          <button type="button" className="dc-set-btn" data-primary="true" onClick={startCreate}>
            <Icon name="plus" size={12} />新建
          </button>
        </div>
      </header>

      {editing
        ? (
          <div className="dc-set-subpage">
            <header className="dc-set-subhead">
              <button type="button" className="dc-set-back" aria-label="返回技能列表" onClick={closeEditor}>
                <Icon name="back" size={12} />
              </button>
              <div className="dc-set-subhead-text">
                <strong>{creating ? '新建技能' : doc?.title ?? selected}</strong>
                <span>{creating ? '目录名与 SKILL.md 内容' : `.dsh-coder/skills/${selected}/SKILL.md`}</span>
              </div>
              {!creating && selected !== undefined && (
                <StatusDot state={skills.find(skill => skill.name === selected)?.enabled === false ? 'off' : 'on'} title="技能状态" />
              )}
            </header>

            <div className="dc-set-form">
              {error !== undefined && <Notice kind="error" text={error} onDismiss={() => setError(undefined)} />}
              {creating && (
                <div className="dc-set-card dc-set-card-pad">
                  <label className="dc-set-field">
                    <span className="dc-set-field-label">目录名<span className="dc-set-field-hint">字母、数字、中文、- _ .</span></span>
                    <TextInput value={name} onChange={setName} placeholder="release-checklist" monospace />
                  </label>
                </div>
              )}
              <div className="dc-set-card dc-set-card-pad">
                <span className="dc-set-field-label">SKILL.md</span>
                <TextArea value={text} onChange={setText} rows={18} monospace placeholder="---&#10;name: …&#10;description: …&#10;---" />
              </div>
            </div>

            <EditorFooter note={dirty ? <span className="dc-set-dirty">未保存</span> : undefined}>
              {!creating && (
                <button type="button" className="dc-set-btn" data-danger="true" onClick={() => setConfirmDelete(true)}>
                  <Icon name="trash" size={11} />删除
                </button>
              )}
              <button type="button" className="dc-set-btn" data-primary="true" disabled={busy || !dirty} onClick={() => { void save() }}>
                {busy ? '保存中…' : '保存'}
              </button>
            </EditorFooter>
            {confirmDelete && (
              <ConfirmInline
                text={`删除技能 ${selected}？整个目录都会被移除。`}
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
              <SearchField value={query} onChange={setQuery} placeholder="搜索技能…" />
              <span className="dc-set-toolbar-hint">{skills.length} 个技能</span>
            </div>
            {skills.length === 0
              ? (
                <div className="dc-set-card">
                  <EmptyState
                    icon="sparkle"
                    title="还没有代码模式技能"
                    detail="新建一个 SKILL.md，或从技能市场下载现成的工作流。"
                    action={(
                      <div className="dc-set-empty-actions">
                        <button type="button" className="dc-set-btn" data-primary="true" onClick={startCreate}>新建技能</button>
                        <button type="button" className="dc-set-btn" onClick={onOpenMarket}>浏览市场</button>
                      </div>
                    )}
                  />
                </div>
              )
              : (
                <div className="dc-set-card">
                  <div className="dc-set-rows">
                    {visible.length === 0 && <p className="dc-set-list-empty">没有匹配的技能，换个关键词试试。</p>}
                    {visible.map(skill => (
                      <SkillRow
                        key={skill.name}
                        skill={skill}
                        onSelect={() => { setCreating(false); setSelected(skill.name) }}
                        onToggle={() => { void toggle(skill) }}
                      />
                    ))}
                  </div>
                </div>
              )}
          </>
        )}
    </div>
  )
}
