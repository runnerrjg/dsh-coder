/**
 * The Coder Settings surface.
 *
 * It is mounted over the editor column (docked) or as a modal, and follows the
 * layout of a classic IDE settings page: a vertical navigation rail on the
 * left, a search box above it, and one settings page on the right.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CoderRuntime } from '../services.ts'
import { CoderError } from '../services.ts'
import { settingsTabStore, useStore } from '../store.ts'
import type { SettingsTab } from '../store.ts'
import { Icon } from '../ui/Icon.tsx'
import type { IconName } from '../ui/Icon.tsx'
import { McpTab } from './McpTab.tsx'
import { ManageView } from './ManageView.tsx'
import { Notice, SearchField } from './parts.tsx'
import { RulesTab } from './RulesTab.tsx'
import { SkillsTab } from './SkillsTab.tsx'
import { MarketView } from './MarketView.tsx'
import type { CoderSettings, MarketKind, McpServerConfig, RuleView, SkillView } from './api.ts'

/** Props of the settings surface. */
export interface SettingsDialogProps {
  readonly runtime: CoderRuntime
  readonly sessionId: string
  readonly onClose: () => void
  /** Leave the workbench for the shipped Agent Settings surface. */
  readonly onOpenAgentSettings: () => void
  /** Fill the host container instead of floating over the workbench. */
  readonly docked?: boolean
}

/** One navigation entry. */
interface NavItem {
  readonly key: SettingsTab
  readonly label: string
  readonly icon: IconName
  readonly count?: number
}

/** One captioned group of navigation entries. */
interface NavGroup {
  readonly title: string
  readonly items: readonly NavItem[]
}

/** Loading state of the three data sources the surface reads together. */
type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready' }
  | { readonly status: 'error', readonly message: string }

/** Turn any rejection into the message the user should read. */
function messageOf(error: unknown): string {
  return error instanceof CoderError ? error.message : error instanceof Error ? error.message : String(error)
}

/** Settings surface component. */
export function SettingsDialog({
  runtime, sessionId, onClose, onOpenAgentSettings, docked = false,
}: SettingsDialogProps) {
  // A previous build shipped two market entries; fold them into one page.
  const storedTab = useStore(settingsTabStore) as string
  const tab: SettingsTab = storedTab === 'mcp-market' || storedTab === 'skill-market'
    ? 'market'
    : storedTab as SettingsTab
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [settings, setSettings] = useState<CoderSettings | undefined>(undefined)
  const [version, setVersion] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<readonly string[]>([])
  const [user, setUser] = useState<string | undefined>(undefined)
  const [rules, setRules] = useState<readonly RuleView[]>([])
  const [skills, setSkills] = useState<readonly SkillView[]>([])
  const [notice, setNotice] = useState<{ kind: 'info' | 'error', text: string } | undefined>(undefined)
  const [navQuery, setNavQuery] = useState('')
  // Which installed list the manager opens on: carried over from the market tab.
  const [manageKind, setManageKind] = useState<MarketKind>('skill')
  const alive = useRef(true)
  const controller = useRef<AbortController>(new AbortController())

  const notify = useCallback((kind: 'info' | 'error', text: string) => {
    setNotice({ kind, text })
  }, [])

  const refreshRules = useCallback(async (): Promise<void> => {
    const rows = await runtime.settings.rules(sessionId, controller.current.signal)
    if (alive.current) setRules(rows)
  }, [runtime, sessionId])

  const refreshSkills = useCallback(async (): Promise<void> => {
    const rows = await runtime.settings.skills(sessionId, controller.current.signal)
    if (alive.current) setSkills(rows)
  }, [runtime, sessionId])

  const load = useCallback(async (): Promise<void> => {
    setState({ status: 'loading' })
    controller.current.abort()
    const next = new AbortController()
    controller.current = next
    try {
      const [document, ruleRows, skillRows] = await Promise.all([
        runtime.settings.get(sessionId, next.signal),
        runtime.settings.rules(sessionId, next.signal),
        runtime.settings.skills(sessionId, next.signal),
      ])
      if (!alive.current || next.signal.aborted) return
      setSettings(document.settings)
      setVersion(document.version)
      setWarnings(document.warnings)
      setUser(document.user)
      setRules(ruleRows)
      setSkills(skillRows)
      setState({ status: 'ready' })
    } catch (error) {
      if (!alive.current || next.signal.aborted) return
      setState({ status: 'error', message: messageOf(error) })
    }
  }, [runtime, sessionId])

  useEffect(() => {
    alive.current = true
    void load()
    return () => {
      alive.current = false
      controller.current.abort()
    }
  }, [load])

  // Rewrite the legacy value so the next open starts on the merged page.
  useEffect(() => {
    if (storedTab !== tab) settingsTabStore.set(tab)
  }, [storedTab, tab])

  // Esc closes the surface; it owns no other global shortcut.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  /** Persist the whole document; the pages build it from their own edits. */
  const saveSettings = useCallback(async (next: CoderSettings): Promise<boolean> => {
    try {
      const saved = await runtime.settings.save(sessionId, next, version, controller.current.signal)
      if (!alive.current) return true
      setSettings(saved.settings)
      setVersion(saved.version)
      return true
    } catch (error) {
      if (alive.current) notify('error', messageOf(error))
      return false
    }
  }, [runtime, sessionId, version, notify])

  const groups: readonly NavGroup[] = useMemo(() => [
    {
      title: '服务器',
      items: [{ key: 'mcp', label: 'MCP', icon: 'plug', count: settings === undefined ? 0 : Object.keys(settings.mcp).length }],
    },
    {
      title: '扩展',
      items: [
        { key: 'skills', label: '技能', icon: 'sparkle', count: skills.length },
        { key: 'rules', label: '规则', icon: 'rules', count: rules.length },
      ],
    },
    {
      title: '发现',
      items: [{ key: 'market', label: '市场', icon: 'shop' }],
    },
  ], [settings, skills.length, rules.length])

  const visibleGroups = useMemo(() => {
    const needle = navQuery.trim().toLowerCase()
    if (needle === '') return groups
    return groups
      .map(group => ({ ...group, items: group.items.filter(item => item.label.toLowerCase().includes(needle)) }))
      .filter(group => group.items.length > 0)
  }, [groups, navQuery])

  const openMarket = (): void => { settingsTabStore.set('market') }

  // The manager edits the same document as the dedicated pages, so a switch
  // there and a switch here cannot drift apart.
  const toggleSkill = async (skill: SkillView): Promise<void> => {
    if (settings === undefined) return
    const next: CoderSettings = {
      ...settings,
      skills: { enabled: { ...settings.skills.enabled, [skill.name]: !skill.enabled } },
    }
    if (await saveSettings(next)) await refreshSkills()
  }

  const toggleMcp = async (name: string, entry: McpServerConfig): Promise<void> => {
    if (settings === undefined) return
    await saveSettings({ ...settings, mcp: { ...settings.mcp, [name]: { ...entry, enabled: !entry.enabled } } })
  }

  const panel = (
    <section
      className="dc-set-dialog"
      data-docked={docked}
      role="dialog"
      aria-modal={docked ? undefined : true}
      aria-label="Coder 设置"
    >
      <div className="dc-set-shell">
        <aside className="dc-set-nav">
          <header className="dc-set-nav-head">
            <span className="dc-set-nav-avatar"><Icon name="settings" size={15} /></span>
            <div className="dc-set-nav-title">
              <strong>Coder 设置</strong>
              <span>{user === undefined ? '仅作用于代码模式' : `仅作用于 ${user}`}</span>
            </div>
          </header>
          <div className="dc-set-nav-search">
            <SearchField value={navQuery} onChange={setNavQuery} placeholder="搜索设置…" />
          </div>
          <nav className="dc-set-nav-list" aria-label="设置分类">
            {visibleGroups.map(group => (
              <div className="dc-set-nav-group" key={group.title}>
                <span className="dc-set-nav-caption">{group.title}</span>
                {group.items.map(item => (
                  <button
                    key={item.key}
                    type="button"
                    className="dc-set-nav-item"
                    data-active={tab === item.key || (item.key === 'market' && tab === 'manage')}
                    aria-current={tab === item.key || (item.key === 'market' && tab === 'manage') ? 'page' : undefined}
                    onClick={() => settingsTabStore.set(item.key)}
                  >
                    <Icon name={item.icon} size={13} />
                    <span className="dc-set-nav-label">{item.label}</span>
                    {item.count !== undefined && item.count > 0 && (
                      <span className="dc-set-nav-count">{item.count}</span>
                    )}
                  </button>
                ))}
              </div>
            ))}
            {visibleGroups.length === 0 && <p className="dc-set-nav-empty">没有匹配的设置项</p>}
          </nav>
          <footer className="dc-set-nav-foot">
            <button type="button" className="dc-set-linkbtn" onClick={onOpenAgentSettings} title="打开 Agent 模式的官方设置">
              <Icon name="external" size={12} />Agent 设置
            </button>
          </footer>
        </aside>

        <main className="dc-set-content">
          <button type="button" className="dc-set-close" onClick={onClose} aria-label="关闭设置">
            <Icon name="close" size={15} />
          </button>
          {notice !== undefined && <Notice kind={notice.kind} text={notice.text} onDismiss={() => setNotice(undefined)} />}
          {warnings.length > 0 && <Notice kind="warn" text={warnings.join('；')} />}
          {state.status === 'loading' && (
            <div className="dc-set-skeleton" aria-label="正在读取设置">
              <span /><span /><span />
            </div>
          )}
          {state.status === 'error' && (
            <div className="dc-set-error">
              <Icon name="warning" size={20} />
              <strong>读取设置失败</strong>
              <p>{state.message}</p>
              <button type="button" className="dc-set-btn" data-primary="true" onClick={() => { void load() }}>重试</button>
            </div>
          )}
          {state.status === 'ready' && settings !== undefined && (
            tab === 'mcp'
              ? (
                <McpTab
                  client={runtime.settings}
                  sessionId={sessionId}
                  settings={settings}
                  user={user}
                  onSave={saveSettings}
                  onOpenMarket={openMarket}
                  notify={notify}
                />
              )
              : tab === 'skills'
                ? (
                  <SkillsTab
                    client={runtime.settings}
                    sessionId={sessionId}
                    settings={settings}
                    skills={skills}
                    onSave={saveSettings}
                    onRefresh={refreshSkills}
                    onOpenMarket={openMarket}
                    notify={notify}
                  />
                )
                : tab === 'rules'
                  ? <RulesTab client={runtime.settings} sessionId={sessionId} rules={rules} onRefresh={refreshRules} notify={notify} />
                  : tab === 'manage'
                    ? (
                      <ManageView
                        settings={settings}
                        skills={skills}
                        kind={manageKind}
                        onKindChange={setManageKind}
                        onToggleSkill={toggleSkill}
                        onToggleMcp={toggleMcp}
                        onBack={openMarket}
                      />
                    )
                    : (
                      <MarketView
                        client={runtime.settings}
                        sessionId={sessionId}
                        notify={notify}
                        onManage={(kind) => {
                          setManageKind(kind)
                          settingsTabStore.set('manage')
                        }}
                        onInstalled={async (result) => {
                          await load()
                          settingsTabStore.set(result.kind === 'mcp' ? 'mcp' : 'skills')
                        }}
                      />
                    )
          )}
        </main>
      </div>
    </section>
  )

  // Docked, the panel is just another column: no backdrop and no centering.
  if (docked) return panel
  return (
    <div className="dc-set-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}>
      {panel}
    </div>
  )
}
