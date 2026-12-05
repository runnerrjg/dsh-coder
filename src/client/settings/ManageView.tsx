/**
 * Installed-extensions manager reached from 市场 → 管理.
 *
 * It lists what this workspace already has — the SKILL.md folders under
 * `.dsh-coder/skills` and the MCP servers stored in `.dsh-coder/settings.json` —
 * and lets each entry be switched off without deleting it. Nothing here reads a
 * catalog or touches the Host's own MCP table.
 */
import { useMemo, useState } from 'react'
import { Icon } from '../ui/Icon.tsx'
import type { CoderSettings, MarketKind, McpServerConfig, SkillView } from './api.ts'
import { EmptyState, SearchField, Toggle } from './parts.tsx'

/** Props of the manager page. */
export interface ManageViewProps {
  readonly settings: CoderSettings
  readonly skills: readonly SkillView[]
  /** Catalog tab the manager opens on, carried over from the market page. */
  readonly kind: MarketKind
  readonly onKindChange: (kind: MarketKind) => void
  readonly onToggleSkill: (skill: SkillView) => void | Promise<void>
  readonly onToggleMcp: (name: string, entry: McpServerConfig) => void | Promise<void>
  readonly onBack: () => void
}

/** Tabs the manager shows, with their captions. */
const TABS: readonly { readonly kind: MarketKind, readonly label: string }[] = [
  { kind: 'skill', label: '技能' },
  { kind: 'mcp', label: 'MCP' },
]

/** Short description of one MCP entry. */
function mcpDetail(entry: McpServerConfig): string {
  if (entry.transport === 'stdio') return entry.command ?? 'stdio'
  return entry.url ?? entry.transport
}

/** Manager page component. */
export function ManageView({
  settings, skills, kind, onKindChange, onToggleSkill, onToggleMcp, onBack,
}: ManageViewProps) {
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState<string | undefined>(undefined)

  const entries = useMemo(() => Object.entries(settings.mcp), [settings.mcp])
  const needle = query.trim().toLowerCase()
  const visibleSkills = needle === ''
    ? skills
    : skills.filter(skill => skill.name.toLowerCase().includes(needle)
      || skill.title.toLowerCase().includes(needle)
      || skill.description.toLowerCase().includes(needle))
  const visibleMcp = needle === ''
    ? entries
    : entries.filter(([name, entry]) => name.toLowerCase().includes(needle)
      || mcpDetail(entry).toLowerCase().includes(needle))

  /** Run one switch, keeping the row disabled until the write lands. */
  const run = async (key: string, action: () => void | Promise<void>): Promise<void> => {
    setPending(key)
    try {
      await action()
    } finally {
      setPending(undefined)
    }
  }

  const count = kind === 'skill' ? skills.length : entries.length

  return (
    <div className="dc-set-page">
      <header className="dc-set-page-head">
        <div>
          <button type="button" className="dc-set-linkbtn" onClick={onBack}>
            <Icon name="back" size={11} />返回市场
          </button>
          <h3>管理</h3>
          <p>管理已安装的技能与 MCP 服务器；关掉开关只是停用，配置仍然留在工作区。</p>
        </div>
      </header>

      <div className="dc-set-market-toolbar">
        <div className="dc-set-market-tabs" role="tablist" aria-label="已安装分类">
          {TABS.map(item => (
            <button
              key={item.kind}
              type="button"
              role="tab"
              aria-selected={kind === item.kind}
              data-active={kind === item.kind}
              onClick={() => { setQuery(''); onKindChange(item.kind) }}
            >
              {item.label} {item.kind === 'skill' ? skills.length : entries.length}
            </button>
          ))}
        </div>
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={kind === 'skill' ? '搜索技能…' : '搜索 MCP 服务器…'}
        />
      </div>

      {count === 0
        ? (
          <div className="dc-set-card">
            <EmptyState
              icon={kind === 'skill' ? 'sparkle' : 'plug'}
              title={kind === 'skill' ? '还没有安装技能' : '还没有配置 MCP 服务器'}
              detail={kind === 'skill' ? '从市场安装一个技能，或到技能页新建。' : '从市场安装一个 MCP 服务器，或到 MCP 页新增。'}
              action={<button type="button" className="dc-set-btn" data-primary="true" onClick={onBack}>去市场看看</button>}
            />
          </div>
        )
        : kind === 'skill'
          ? (
            visibleSkills.length === 0
              ? <div className="dc-set-card"><EmptyState icon="sparkle" title="没有匹配的技能" detail="换一个关键词试试。" /></div>
              : (
                <div className="dc-set-card dc-set-manage-list">
                  {visibleSkills.map(skill => (
                    <article className="dc-set-manage-row" key={skill.name}>
                      <span className="dc-set-manage-icon" data-kind="skill">
                        <Icon name="sparkle" size={15} />
                      </span>
                      <div className="dc-set-manage-body">
                        <span className="dc-set-manage-name">
                          {skill.name}
                          <em className="dc-set-manage-src">本地</em>
                        </span>
                        <p className="dc-set-manage-desc">
                          {skill.description === '' ? skill.title : skill.description}
                        </p>
                      </div>
                      <Toggle
                        checked={skill.enabled}
                        label={skill.enabled ? `停用 ${skill.name}` : `启用 ${skill.name}`}
                        onChange={() => { void run(`skill:${skill.name}`, () => onToggleSkill(skill)) }}
                        disabled={pending === `skill:${skill.name}`}
                      />
                    </article>
                  ))}
                </div>
              )
          )
          : (
            visibleMcp.length === 0
              ? <div className="dc-set-card"><EmptyState icon="plug" title="没有匹配的 MCP 服务器" detail="换一个关键词试试。" /></div>
              : (
                <div className="dc-set-card dc-set-manage-list">
                  {visibleMcp.map(([name, entry]) => (
                    <article className="dc-set-manage-row" key={name}>
                      <span className="dc-set-manage-icon" data-kind="mcp">
                        <Icon name="plug" size={15} />
                      </span>
                      <div className="dc-set-manage-body">
                        <span className="dc-set-manage-name">
                          {name}
                          <em className="dc-set-manage-src">本工作区</em>
                        </span>
                        <p className="dc-set-manage-desc">{entry.transport} · {mcpDetail(entry)}</p>
                      </div>
                      <Toggle
                        checked={entry.enabled}
                        label={entry.enabled ? `停用 ${name}` : `启用 ${name}`}
                        onChange={() => { void run(`mcp:${name}`, () => onToggleMcp(name, entry)) }}
                        disabled={pending === `mcp:${name}`}
                      />
                    </article>
                  ))}
                </div>
              )
          )}
    </div>
  )
}
