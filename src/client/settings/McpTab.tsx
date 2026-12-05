/**
 * MCP page of the coder settings surface.
 *
 * The page lists the coder-only servers as a settings card and opens one
 * server's form in a sub-page. These entries never reach the Host's
 * process-wide MCP manager, so a row here cannot change the Agent mode.
 */
import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { CoderError } from '../services.ts'
import type { CoderSettings, McpServerConfig, McpTransport, ProbeResult, SettingsClient } from './api.ts'
import {
  ConfirmInline, EditorFooter, EmptyState, Field, Notice, SearchField, StatusDot, TextArea, TextInput, Toggle,
} from './parts.tsx'
import { MCP_JSON_EXAMPLE, parseMcpJson } from './mcpJson.ts'

/** Props of the MCP page. */
export interface McpTabProps {
  readonly client: SettingsClient
  readonly sessionId: string
  readonly settings: CoderSettings
  /** Login name of the Host process, printed in the page copy. */
  readonly user?: string
  /** Persist a new document; resolves true when the write landed. */
  readonly onSave: (next: CoderSettings) => Promise<boolean>
  /** Switch the rail to the MCP catalog. */
  readonly onOpenMarket: () => void
  readonly notify: (kind: 'info' | 'error', text: string) => void
}

/** The editor's own field state, all strings so partial input stays editable. */
interface Draft {
  readonly name: string
  readonly transport: McpTransport
  readonly command: string
  readonly url: string
  readonly args: string
  readonly env: string
  readonly headers: string
  readonly cwd: string
  readonly timeout: string
  readonly enabled: boolean
}

/** Empty draft for a brand-new stdio server. */
const EMPTY_DRAFT: Draft = {
  name: '',
  transport: 'stdio',
  command: '',
  url: '',
  args: '',
  env: '',
  headers: '',
  cwd: '',
  timeout: '',
  enabled: true,
}

/** Render a key/value map as editable `KEY=VALUE` lines. */
function mapText(map: Readonly<Record<string, string>> | undefined): string {
  if (map === undefined) return ''
  return Object.entries(map).map(([key, value]) => `${key}=${value}`).join('\n')
}

/** Parse `KEY=VALUE` lines, ignoring blanks and `#` comments. */
function parseMap(text: string, field: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const index = line.indexOf('=')
    if (index <= 0) throw new Error(`${field} 的 “${line}” 行缺少 “=”`)
    result[line.slice(0, index).trim()] = line.slice(index + 1)
  }
  return result
}

/** Build the editor draft from one stored entry. */
function draftOf(name: string, entry: McpServerConfig): Draft {
  return {
    name,
    transport: entry.transport,
    command: entry.command ?? '',
    url: entry.url ?? '',
    args: (entry.args ?? []).join('\n'),
    env: mapText(entry.env),
    headers: mapText(entry.headers),
    cwd: entry.cwd ?? '',
    timeout: entry.startupTimeoutMs === undefined ? '' : String(entry.startupTimeoutMs),
    enabled: entry.enabled,
  }
}

/** Turn a draft back into a stored entry. */
function entryOf(draft: Draft): McpServerConfig {
  const args = draft.args.split('\n').map(line => line.trim()).filter(line => line !== '')
  const timeout = draft.timeout.trim() === '' ? undefined : Number(draft.timeout)
  if (timeout !== undefined && !Number.isFinite(timeout)) throw new Error('超时必须是数字')
  const base = { enabled: draft.enabled, ...timeout === undefined ? {} : { startupTimeoutMs: timeout } }
  if (draft.transport === 'stdio') {
    if (draft.command.trim() === '') throw new Error('stdio 服务器需要命令')
    const env = parseMap(draft.env, '环境变量')
    return {
      ...base,
      transport: 'stdio',
      command: draft.command.trim(),
      ...args.length === 0 ? {} : { args },
      ...draft.cwd.trim() === '' ? {} : { cwd: draft.cwd.trim() },
      ...Object.keys(env).length === 0 ? {} : { env },
    }
  }
  if (draft.url.trim() === '') throw new Error('远程服务器需要地址')
  const headers = parseMap(draft.headers, '请求头')
  return {
    ...base,
    transport: draft.transport,
    url: draft.url.trim(),
    ...args.length === 0 ? {} : { args },
    ...Object.keys(headers).length === 0 ? {} : { headers },
  }
}

/** One MCP server row: the name opens the editor, the switch toggles it. */
function McpRow({ name, entry, probe, onSelect, onToggle }: {
  readonly name: string
  readonly entry: McpServerConfig
  readonly probe: ProbeResult | 'busy' | undefined
  readonly onSelect: () => void
  readonly onToggle: () => void
}) {
  const state = probe === 'busy' ? 'busy' : probe === undefined ? (entry.enabled ? 'on' : 'off') : probe.ok ? 'on' : 'error'
  return (
    <div className="dc-set-row">
      <button type="button" className="dc-set-row-main" onClick={onSelect}>
        <StatusDot
          state={state}
          title={probe === 'busy' ? '正在连接' : probe === undefined ? (entry.enabled ? '已启用' : '已停用') : probe.ok ? '连通' : '连接失败'}
        />
        <span className="dc-set-row-text">
          <span className="dc-set-row-title">{name}</span>
          <span className="dc-set-row-sub">
            {entry.transport === 'stdio' ? entry.command ?? 'stdio' : entry.url ?? entry.transport}
          </span>
        </span>
        {probe !== undefined && probe !== 'busy' && probe.ok && (
          <span className="dc-set-badge" data-tone="installed">{probe.tools?.length ?? 0} tools</span>
        )}
        <Icon name="chevron-right" size={11} />
      </button>
      <Toggle checked={entry.enabled} label={entry.enabled ? `停用 ${name}` : `启用 ${name}`} onChange={onToggle} />
    </div>
  )
}

/** MCP page component. */
export function McpTab({ client, sessionId, settings, user, onSave, onOpenMarket, notify }: McpTabProps) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | undefined>(undefined)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [original, setOriginal] = useState<Draft>(EMPTY_DRAFT)
  const [probes, setProbes] = useState<Readonly<Record<string, ProbeResult | 'busy'>>>({})
  const [error, setError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Manual JSON is the default way in: most servers publish a copy-paste block.
  const [createMode, setCreateMode] = useState<'json' | 'form'>('json')
  const [jsonText, setJsonText] = useState('')

  const entries = useMemo(() => Object.entries(settings.mcp), [settings.mcp])
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return entries
    return entries.filter(([name, entry]) => name.toLowerCase().includes(needle)
      || entry.transport.includes(needle)
      || (entry.command ?? '').toLowerCase().includes(needle)
      || (entry.url ?? '').toLowerCase().includes(needle))
  }, [entries, query])

  // Following the stored document: a rename or a save refreshes the draft.
  useEffect(() => {
    if (selected === undefined) return
    const entry = settings.mcp[selected]
    if (entry === undefined) {
      setSelected(undefined)
      return
    }
    const next = draftOf(selected, entry)
    setDraft(next)
    setOriginal(next)
    setError(undefined)
    setConfirmDelete(false)
  }, [selected, settings.mcp])

  const editorEntry = selected === undefined ? undefined : settings.mcp[selected]
  const editing = creating || editorEntry !== undefined
  const dirty = creating ? true : JSON.stringify(draft) !== JSON.stringify(original)
  const patch = (part: Partial<Draft>): void => { setDraft(current => ({ ...current, ...part })) }

  const closeEditor = (): void => {
    setCreating(false)
    setSelected(undefined)
    setError(undefined)
    setConfirmDelete(false)
  }

  const startCreate = (): void => {
    setCreating(true)
    setSelected(undefined)
    setDraft(EMPTY_DRAFT)
    setOriginal(EMPTY_DRAFT)
    setCreateMode('json')
    setJsonText('')
    setError(undefined)
    setConfirmDelete(false)
  }

  /** Import every server in the pasted JSON in one write. */
  const saveJson = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      const parsed = parseMcpJson(jsonText)
      const conflicts = parsed.filter(server => settings.mcp[server.name] !== undefined).map(server => server.name)
      if (conflicts.length > 0) throw new Error(`这些服务器已存在：${conflicts.join('、')}。请改名后再导入。`)
      const mcp = { ...settings.mcp }
      for (const server of parsed) mcp[server.name] = server.entry
      if (await onSave({ ...settings, mcp })) {
        setCreating(false)
        setSelected(parsed[0]?.name)
        notify('info', `已导入 ${parsed.length} 个 MCP 服务器`)
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError))
    } finally {
      setBusy(false)
    }
  }

  const save = async (): Promise<void> => {
    const name = creating ? draft.name.trim() : selected
    if (name === undefined || name === '') {
      setError('先给服务器起一个名字')
      return
    }
    if (creating && settings.mcp[name] !== undefined) {
      setError(`服务器 ${name} 已存在`)
      return
    }
    setBusy(true)
    try {
      const entry = entryOf(draft)
      const next: CoderSettings = { ...settings, mcp: { ...settings.mcp, [name]: entry } }
      if (await onSave(next)) {
        setCreating(false)
        setSelected(name)
        setError(undefined)
        notify('info', `已保存 ${name}`)
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    const name = selected
    if (name === undefined) return
    setBusy(true)
    try {
      const mcp = { ...settings.mcp }
      delete mcp[name]
      if (await onSave({ ...settings, mcp })) {
        closeEditor()
        notify('info', `已删除 ${name}`)
      }
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (name: string): Promise<void> => {
    const entry = settings.mcp[name]
    if (entry === undefined) return
    await onSave({
      ...settings,
      mcp: { ...settings.mcp, [name]: { ...entry, enabled: !entry.enabled } },
    })
  }

  const probe = async (name: string): Promise<void> => {
    setProbes(current => ({ ...current, [name]: 'busy' }))
    try {
      const result = await client.probe(sessionId, name)
      setProbes(current => ({ ...current, [name]: result }))
    } catch (probeError) {
      const result: ProbeResult = {
        ok: false,
        stage: 'initialize',
        durationMs: 0,
        message: probeError instanceof CoderError ? probeError.message : String(probeError),
      }
      setProbes(current => ({ ...current, [name]: result }))
    }
  }

  const probeOfSelected = selected === undefined ? undefined : probes[selected]

  return (
    <div className="dc-set-page">
      <header className="dc-set-page-head">
        <div>
          <h3>MCP 服务器</h3>
          <p>{user === undefined ? '仅代码模式可用' : `仅 ${user} 可用`}，配置保存在工作区的 .dsh-coder/settings.json，不会写入全局 MCP 配置。</p>
        </div>
        <div className="dc-set-page-actions">
          <button type="button" className="dc-set-btn" onClick={onOpenMarket}>
            <Icon name="plug" size={12} />浏览市场
          </button>
          <button type="button" className="dc-set-btn" data-primary="true" onClick={startCreate}>
            <Icon name="plus" size={12} />新增
          </button>
        </div>
      </header>

      {editing
        ? (
          <div className="dc-set-subpage">
            <header className="dc-set-subhead">
              <button type="button" className="dc-set-back" aria-label="返回服务器列表" onClick={closeEditor}>
                <Icon name="back" size={12} />
              </button>
              <div className="dc-set-subhead-text">
                <strong>{creating ? (createMode === 'json' ? '导入配置' : '手动配置') : draft.name}</strong>
                <span>
                  {creating
                    ? createMode === 'json' ? '从 MCP Servers 的介绍页复制 JSON' : '选择传输方式并填写连接信息'
                    : `transport · ${draft.transport}`}
                </span>
              </div>
              {creating && (
                <button
                  type="button"
                  className="dc-set-btn"
                  onClick={() => setCreateMode(createMode === 'json' ? 'form' : 'json')}
                >
                  {createMode === 'json' ? '表单配置' : '原始配置（JSON）'}
                </button>
              )}
              {!creating && <StatusDot state={draft.enabled ? 'on' : 'off'} title={draft.enabled ? '已启用' : '已停用'} />}
            </header>

            {creating && createMode === 'json'
              ? (
                <div className="dc-set-form">
                  {error !== undefined && <Notice kind="error" text={error} onDismiss={() => setError(undefined)} />}
                  <p className="dc-set-hint">
                    从 MCP Servers 的介绍页复制 JSON（优先 NPX 或 UVX 配置），直接粘贴到下面。
                  </p>
                  <TextArea
                    value={jsonText}
                    onChange={setJsonText}
                    rows={14}
                    monospace
                    placeholder={MCP_JSON_EXAMPLE}
                  />
                </div>
              )
              : (
            <div className="dc-set-form">
              {error !== undefined && <Notice kind="error" text={error} onDismiss={() => setError(undefined)} />}
              <div className="dc-set-card dc-set-card-pad">
                <Field label="名称" hint={user === undefined ? '仅用于本工作区的代码模式' : `仅用于 ${user} 在本工作区的配置`}>
                  <TextInput value={draft.name} onChange={name => patch({ name })} placeholder="例如 filesystem" monospace disabled={!creating} />
                </Field>
                <Field label="传输方式">
                  <div className="dc-set-segmented">
                    {(['stdio', 'http', 'sse'] as const).map(transport => (
                      <button key={transport} type="button" data-active={draft.transport === transport} onClick={() => patch({ transport })}>
                        {transport}
                      </button>
                    ))}
                  </div>
                </Field>
                {draft.transport === 'stdio'
                  ? (
                    <>
                      <Field label="命令">
                        <TextInput value={draft.command} onChange={command => patch({ command })} placeholder="npx" monospace />
                      </Field>
                      <Field label="参数" hint="每行一个">
                        <TextArea value={draft.args} onChange={args => patch({ args })} rows={3} monospace placeholder={'-y\n@modelcontextprotocol/server-filesystem\n.'} />
                      </Field>
                      <Field label="工作目录" hint="相对工作区，留空为根目录">
                        <TextInput value={draft.cwd} onChange={cwd => patch({ cwd })} placeholder="." monospace />
                      </Field>
                      <Field label="环境变量" hint="每行 KEY=VALUE">
                        <TextArea value={draft.env} onChange={env => patch({ env })} rows={3} monospace placeholder="API_KEY=..." />
                      </Field>
                    </>
                  )
                  : (
                    <>
                      <Field label="地址">
                        <TextInput value={draft.url} onChange={url => patch({ url })} placeholder="https://example.com/mcp" monospace />
                      </Field>
                      <Field label="请求头" hint="每行 KEY=VALUE">
                        <TextArea value={draft.headers} onChange={headers => patch({ headers })} rows={3} monospace placeholder="Authorization=Bearer ..." />
                      </Field>
                    </>
                  )}
                <Field label="启动超时" hint="毫秒，留空用默认 5000">
                  <TextInput value={draft.timeout} onChange={timeout => patch({ timeout })} placeholder="5000" monospace />
                </Field>
                <label className="dc-set-check">
                  <input type="checkbox" checked={draft.enabled} onChange={event => patch({ enabled: event.target.checked })} />
                  启用这个服务器
                </label>
              </div>
            </div>
              )}

            {creating && createMode === 'json'
              ? (
                <EditorFooter
                  note={(
                    <span className="dc-set-warn">
                      <Icon name="warning" size={12} />配置前请确认来源，甄别风险
                    </span>
                  )}
                >
                  <button type="button" className="dc-set-btn" onClick={closeEditor}>取消</button>
                  <button type="button" className="dc-set-btn" data-primary="true" disabled={busy} onClick={() => { void saveJson() }}>
                    {busy ? '导入中…' : '确认'}
                  </button>
                </EditorFooter>
              )
              : (
            <EditorFooter note={dirty ? <span className="dc-set-dirty">未保存</span> : undefined}>
              {!creating && probeOfSelected !== undefined && probeOfSelected !== 'busy' && (
                <span className="dc-set-probe" data-ok={probeOfSelected.ok}>
                  {probeOfSelected.ok ? `连通 · ${probeOfSelected.tools?.length ?? 0} 个工具 · ${probeOfSelected.durationMs}ms` : probeOfSelected.message}
                </span>
              )}
              {!creating && (
                <button type="button" className="dc-set-btn" disabled={busy || probeOfSelected === 'busy'} onClick={() => { void probe(draft.name) }}>
                  <Icon name="play" size={11} />
                  {probeOfSelected === 'busy' ? '连接中…' : '探活'}
                </button>
              )}
              {!creating && (
                <button type="button" className="dc-set-btn" data-danger="true" onClick={() => setConfirmDelete(true)}>
                  <Icon name="trash" size={11} />删除
                </button>
              )}
              {creating && (
                <button type="button" className="dc-set-btn" onClick={closeEditor}>取消</button>
              )}
              <button type="button" className="dc-set-btn" data-primary="true" disabled={busy || (!creating && !dirty)} onClick={() => { void save() }}>
                保存
              </button>
            </EditorFooter>
              )}
            {confirmDelete && (
              <ConfirmInline
                text={`删除 ${draft.name}？服务器配置会从本工作区移除。`}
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
              <SearchField value={query} onChange={setQuery} placeholder="搜索 MCP 服务器…" />
              <span className="dc-set-toolbar-hint">{entries.length} 个服务器</span>
            </div>
            {entries.length === 0
              ? (
                <div className="dc-set-card">
                  <EmptyState
                    icon="plug"
                    title="还没有 MCP 服务器"
                    detail="新增一个 stdio 命令或 HTTP 端点，或从 MCP 市场安装。"
                    action={(
                      <div className="dc-set-empty-actions">
                        <button type="button" className="dc-set-btn" data-primary="true" onClick={startCreate}>新增 MCP 服务器</button>
                        <button type="button" className="dc-set-btn" onClick={onOpenMarket}>浏览市场</button>
                      </div>
                    )}
                  />
                </div>
              )
              : (
                <div className="dc-set-card">
                  <div className="dc-set-rows">
                    {visible.length === 0 && <p className="dc-set-list-empty">没有匹配的服务器，换个关键词试试。</p>}
                    {visible.map(([name, entry]) => (
                      <McpRow
                        key={name}
                        name={name}
                        entry={entry}
                        probe={probes[name]}
                        onSelect={() => { setCreating(false); setSelected(name) }}
                        onToggle={() => { void toggle(name) }}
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
