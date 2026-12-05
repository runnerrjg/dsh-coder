/**
 * Unified market page: one rail entry that browses both catalogs.
 *
 * The MCP tab reads the official MCP registry, the skill tab reads ClawHub.
 * Installing only writes `.dsh-coder/`, so neither catalog can change what the
 * plain Agent mode sees.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { CoderError } from '../services.ts'
import type { MarketEntry, MarketInstall, MarketKind, SettingsClient } from './api.ts'
import { EmptyState, Notice, SearchField } from './parts.tsx'

/** Props of the market page. */
export interface MarketViewProps {
  readonly client: SettingsClient
  readonly sessionId: string
  /** Called after the Host reported a successful install. */
  readonly onInstalled: (result: MarketInstall) => void | Promise<void>
  /** Leave the market for the installed page of that kind. */
  readonly onManage: (kind: MarketKind) => void
  readonly notify: (kind: 'info' | 'error', text: string) => void
}

/** Copy that differs between the two tabs. */
const COPY: Record<MarketKind, { search: string, empty: string, install: string, intro: string }> = {
  mcp: {
    search: '搜索 MCP 服务器…',
    empty: '没有找到 MCP 服务器，换一个关键词试试。',
    install: '安装',
    intro: '来自官方 MCP Registry，安装后写入 .dsh-coder/settings.json。',
  },
  skill: {
    search: '搜索技能…',
    empty: '没有找到技能，换一个关键词试试。',
    install: '安装',
    intro: '来自 ClawHub 技能目录，安装后成为一个普通的代码模式技能。',
  },
}

/** Endpoint summary shown on the card and in the detail page. */
function endpointLabel(entry: MarketEntry): string {
  if (entry.kind === 'skill') return entry.version === undefined ? 'SKILL.md' : `v${entry.version}`
  if (entry.transport === 'stdio') return entry.command ?? 'stdio'
  return entry.transport ?? 'remote'
}

/** One catalog card: icon, title, description and the install action. */
function MarketCard({ entry, busy, onOpen, onInstall }: {
  readonly entry: MarketEntry
  readonly busy: boolean
  readonly onOpen: () => void
  readonly onInstall: () => void
}) {
  return (
    <article className="dc-set-mcard">
      <span className="dc-set-mcard-icon" data-kind={entry.kind}>
        <Icon name={entry.kind === 'mcp' ? 'plug' : 'sparkle'} size={16} />
      </span>
      <div className="dc-set-mcard-body">
        <button type="button" className="dc-set-mcard-title" onClick={onOpen}>
          {entry.name}
        </button>
        <p className="dc-set-mcard-desc">{entry.description === '' ? '这个条目没有提供说明。' : entry.description}</p>
        <span className="dc-set-mcard-meta">
          {entry.source} · {endpointLabel(entry)}
          {entry.downloads === undefined ? '' : ` · ${entry.downloads.toLocaleString()} 次下载`}
        </span>
      </div>
      <button
        type="button"
        className="dc-set-btn"
        data-primary={entry.installed === undefined}
        disabled={entry.installed !== undefined || busy}
        onClick={onInstall}
      >
        {busy ? '安装中…' : entry.installed === undefined ? COPY[entry.kind].install : '已安装'}
      </button>
    </article>
  )
}

/** Market page component. */
export function MarketView({ client, sessionId, onInstalled, onManage, notify }: MarketViewProps) {
  const [kind, setKind] = useState<MarketKind>('skill')
  const [query, setQuery] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [category, setCategory] = useState('')
  const [entries, setEntries] = useState<readonly MarketEntry[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [installing, setInstalling] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const request = useRef<AbortController | undefined>(undefined)

  const copy = COPY[kind]
  const selected = useMemo(() => entries.find(entry => entry.id === selectedId), [entries, selectedId])
  const categories = useMemo(() => {
    const seen = new Set<string>()
    for (const entry of entries) {
      for (const value of entry.categories ?? []) seen.add(value)
    }
    return [...seen].slice(0, 8)
  }, [entries])
  const visible = useMemo(
    () => category === '' ? entries : entries.filter(entry => (entry.categories ?? []).includes(category)),
    [entries, category],
  )

  const load = useCallback(async (target: string, append: boolean, from?: string): Promise<void> => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    if (append) setLoadingMore(true)
    else setLoading(true)
    setError(undefined)
    try {
      const page = await client.market(sessionId, kind, target, from, controller.signal)
      if (controller.signal.aborted) return
      setEntries(current => append ? [...current, ...page.entries] : page.entries)
      setCursor(page.nextCursor)
      if (!append) {
        setSelectedId(undefined)
        setCategory('')
      }
    } catch (loadError) {
      if (controller.signal.aborted) return
      setError(loadError instanceof CoderError ? loadError.message : String(loadError))
      if (!append) setEntries([])
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [client, kind, sessionId])

  useEffect(() => {
    const timer = setTimeout(() => { setActiveQuery(query.trim()) }, 350)
    return () => { clearTimeout(timer) }
  }, [query])

  useEffect(() => {
    void load(activeQuery, false)
    return () => { request.current?.abort() }
  }, [activeQuery, load])

  const install = async (entry: MarketEntry): Promise<void> => {
    setInstalling(entry.id)
    setError(undefined)
    try {
      const result = await client.install(sessionId, kind, entry.id)
      setEntries(current => current.map(row => row.id === entry.id
        ? { ...row, installed: row.kind === 'skill' ? true : result.name }
        : row))
      notify('info', kind === 'mcp' ? `已安装 MCP 服务器 ${result.name}` : `已下载技能 ${result.name}`)
      await onInstalled(result)
    } catch (installError) {
      const message = installError instanceof CoderError ? installError.message : String(installError)
      setError(message)
      notify('error', message)
    } finally {
      setInstalling(undefined)
    }
  }

  const switchKind = (next: MarketKind): void => {
    if (next === kind) return
    setKind(next)
    setQuery('')
    setActiveQuery('')
    setCategory('')
    setSelectedId(undefined)
  }

  return (
    <div className="dc-set-page">
      <header className="dc-set-page-head">
        <div>
          <h3>市场</h3>
          <p>发现并安装技能与 MCP 服务器，安装只写入工作区的 .dsh-coder，不影响 Agent 模式。</p>
        </div>
        <div className="dc-set-page-actions">
          <button type="button" className="dc-set-btn" onClick={() => onManage(kind)}>
            <Icon name="settings" size={12} />管理
          </button>
        </div>
      </header>

      <div className="dc-set-market-toolbar">
        <div className="dc-set-market-tabs" role="tablist" aria-label="市场分类">
          {(['skill', 'mcp'] as const).map(item => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={kind === item}
              data-active={kind === item}
              onClick={() => switchKind(item)}
            >
              {item === 'skill' ? '技能' : 'MCP'}
            </button>
          ))}
        </div>
        <SearchField value={query} onChange={setQuery} placeholder={copy.search} />
      </div>

      {categories.length > 0 && (
        <div className="dc-set-chips" role="group" aria-label="分类筛选">
          <button type="button" className="dc-set-chip" data-active={category === ''} onClick={() => setCategory('')}>全部</button>
          {categories.map(value => (
            <button
              key={value}
              type="button"
              className="dc-set-chip"
              data-active={category === value}
              onClick={() => setCategory(value)}
            >
              {value}
            </button>
          ))}
        </div>
      )}

      {error !== undefined && <Notice kind="error" text={error} onDismiss={() => setError(undefined)} />}

      {selected === undefined
        ? (
          <>
            {loading
              ? <div className="dc-set-card"><div className="dc-set-skeleton"><span /><span /><span /></div></div>
              : visible.length === 0
                ? (
                  <div className="dc-set-card">
                    <EmptyState icon={kind === 'mcp' ? 'plug' : 'sparkle'} title="没有结果" detail={copy.empty} />
                  </div>
                )
                : (
                  <div className="dc-set-market-grid">
                    {visible.map(entry => (
                      <MarketCard
                        key={entry.id}
                        entry={entry}
                        busy={installing === entry.id}
                        onOpen={() => setSelectedId(entry.id)}
                        onInstall={() => { void install(entry) }}
                      />
                    ))}
                  </div>
                )}
            {cursor !== null && entries.length > 0 && (
              <button
                type="button"
                className="dc-set-btn dc-set-more"
                disabled={loadingMore}
                onClick={() => { void load(activeQuery, true, cursor) }}
              >
                {loadingMore ? '加载中…' : '加载更多'}
              </button>
            )}
            <p className="dc-set-market-note">{copy.intro}</p>
          </>
        )
        : (
          <div className="dc-set-subpage">
            <header className="dc-set-subhead">
              <button type="button" className="dc-set-back" aria-label="返回市场列表" onClick={() => setSelectedId(undefined)}>
                <Icon name="back" size={12} />
              </button>
              <div className="dc-set-subhead-text">
                <strong>{selected.name}</strong>
                <span>{selected.source}{selected.version === undefined ? '' : ` · v${selected.version}`}</span>
              </div>
              {selected.installed !== undefined && <span className="dc-set-badge" data-tone="installed">已安装</span>}
            </header>

            <div className="dc-set-form">
              <div className="dc-set-card dc-set-card-pad">
                <p className="dc-set-market-desc">{selected.description === '' ? '这个条目没有提供说明。' : selected.description}</p>
                <div className="dc-set-kv">
                  <span className="dc-set-field-label">{selected.kind === 'mcp' ? '连接方式' : '安装路径'}</span>
                  <code>{
                    selected.kind === 'mcp'
                      ? selected.transport === 'stdio'
                        ? [selected.command ?? 'stdio', ...(selected.args ?? [])].join(' ')
                        : selected.url ?? selected.transport ?? ''
                      : `.dsh-coder/skills/${selected.slug}/SKILL.md`
                  }</code>
                </div>
                {selected.homepage !== undefined && (
                  <div className="dc-set-kv">
                    <span className="dc-set-field-label">主页</span>
                    <code>{selected.homepage}</code>
                  </div>
                )}
                {selected.env !== undefined && selected.env.length > 0 && (
                  <div className="dc-set-kv">
                    <span className="dc-set-field-label">环境变量<span className="dc-set-field-hint">安装后可在编辑器里填写</span></span>
                    <ul className="dc-set-envlist">
                      {selected.env.map(variable => (
                        <li key={variable.name}>
                          <code>{variable.name}</code>
                          {variable.required && <span className="dc-set-badge">必填</span>}
                          {variable.secret && <span className="dc-set-badge" data-tone="warn">密钥</span>}
                          {variable.description !== undefined && <span className="dc-set-envdesc">{variable.description}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {selected.downloads !== undefined && (
                  <span className="dc-set-field-hint">{selected.downloads.toLocaleString()} 次下载</span>
                )}
              </div>
            </div>

            <div className="dc-set-footer">
              <span className="dc-spacer" />
              <button
                type="button"
                className="dc-set-btn"
                data-primary="true"
                disabled={selected.installed !== undefined || installing === selected.id}
                onClick={() => { void install(selected) }}
              >
                {installing === selected.id ? '安装中…' : selected.installed !== undefined ? '已安装' : '安装到本工作区'}
              </button>
            </div>
          </div>
        )}
    </div>
  )
}
