/**
 * Coder Settings dialog checks.
 *
 * The dialog is driven by React + jsdom: it opens on the remembered tab, saves
 * an MCP entry through the runtime's settings client, filters the merged rule
 * list, and shows Agent instruction files as read-only.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-settings', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/settings/SettingsDialog.tsx',
    'src/client/chat/ChatPane.tsx',
    '--outDir', '.test-build-settings',
    '--rootDir', 'src',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--jsx', 'react-jsx',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle', 'localStorage']) {
  globalThis[key] = dom.window[key]
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { act } = React
const { createRoot } = await import('react-dom/client')
const { SettingsDialog } = await import(new URL('../.test-build-settings/client/settings/SettingsDialog.js', import.meta.url).href)
const { ChatPane } = await import(new URL('../.test-build-settings/client/chat/ChatPane.js', import.meta.url).href)
const { settingsTabStore } = await import(new URL('../.test-build-settings/client/store.js', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

const flush = async () => {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
}

/** A settings client that records writes and serves fixed lists. */
function harness({ settings = { version: 1, mcp: {}, skills: { enabled: {} } }, rules = [], skills = [], marketEntries = [], user = 'roy' } = {}) {
  const calls = []
  let document = settings
  const client = {
    async get() {
      return { settings: document, version: 'v1', warnings: [], user }
    },
    async save(_sessionId, next, expectedVersion) {
      calls.push({ op: 'save', next, expectedVersion })
      document = next
      return { settings: next, version: 'v2' }
    },
    async rules() { return rules },
    async skills() { return skills },
    async getRule() { throw new Error('not used') },
    async writeRule(_sessionId, path, text) {
      calls.push({ op: 'writeRule', path, text })
      return { path, version: 'r2' }
    },
    async createRule(_sessionId, name, text) {
      calls.push({ op: 'createRule', name, text })
      return { path: `.dsh-coder/rules/${name}.md`, version: 'r1' }
    },
    async removeRule() {},
    async getSkill() { throw new Error('not used') },
    async saveSkill() { return { name: 'x', path: 'x', version: 's1' } },
    async removeSkill() {},
    async probe() { return { ok: true, stage: 'tools', tools: ['read'], durationMs: 12, message: 'ok' } },
    async market(_sessionId, kind, query) {
      calls.push({ op: 'market', kind, query })
      return { kind, entries: marketEntries, nextCursor: null }
    },
    async install(_sessionId, kind, id) {
      calls.push({ op: 'install', kind, id })
      return kind === 'mcp'
        ? { kind, name: 'files', entry: { transport: 'stdio', command: 'npx', enabled: true } }
        : { kind, name: 'react', path: '.dsh-coder/skills/react/SKILL.md', version: 's1' }
    },
  }
  return { client, calls }
}

/** Render the dialog over a fake runtime. */
async function render(options) {
  const { client, calls } = harness(options)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(React.createElement(SettingsDialog, {
      runtime: { settings: client },
      sessionId: 's1',
      onClose: () => {},
      onOpenAgentSettings: () => {},
      docked: options?.docked === true,
      compact: options?.compact === true,
    }))
  })
  await flush()
  return { root, calls, container }
}

/** Find one button by its trimmed text. */
function button(container, label) {
  const found = [...container.querySelectorAll('button')].find(node => node.textContent?.trim() === label)
  assert.ok(found, `button “${label}” must exist`)
  return found
}

/** Find one navigation entry by its caption (the count badge follows it). */
function navItem(container, label) {
  const found = [...container.querySelectorAll('.dc-set-nav-item')]
    .find(node => node.textContent?.trim().startsWith(label))
  assert.ok(found, `nav item “${label}” must exist`)
  return found
}

/** Type into a controlled input/textarea the way a user would. */
function typeInto(node, value) {
  const prototype = node.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, value)
  node.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
}

test('the panel opens on a navigation rail with every page', async () => {
  settingsTabStore.set('mcp')
  const { root, container } = await render()
  assert.equal(container.querySelectorAll('.dc-set-nav-item').length, 4, 'three installed pages plus the market')
  assert.equal(container.querySelector('.dc-set-nav-item[data-active="true"]').textContent.includes('MCP'), true)
  assert.ok(container.textContent.includes('仅作用于 roy'), 'the rail names the Host login')
  assert.ok(container.textContent.includes('仅 roy 可用'), 'the page copy names the Host login')
  assert.ok(container.textContent.includes('MCP 服务器'), 'the page renders its heading')
  await act(async () => { root.unmount() })
})

test('switching to skills shows the coder-only empty state', async () => {
  settingsTabStore.set('mcp')
  const { root, container } = await render()
  await act(async () => { navItem(container, '技能').click() })
  await flush()
  assert.ok(container.textContent.includes('还没有代码模式技能'))
  assert.ok(container.textContent.includes('.dsh-coder/skills'))
  await act(async () => { root.unmount() })
})

test('an MCP server can be created from the editor', async () => {
  settingsTabStore.set('mcp')
  const { root, calls, container } = await render()
  await act(async () => { button(container, '新增 MCP 服务器').click() })
  // A new server opens on the paste-JSON page; the field form is one click away.
  assert.ok(container.querySelector('textarea[placeholder*="mcpServers"]'), 'the paste box must come first')
  await act(async () => { button(container, '表单配置').click() })
  const name = container.querySelector('input[placeholder="例如 filesystem"]')
  const command = container.querySelector('input[placeholder="npx"]')
  assert.ok(name && command, 'the create form must expose name and command')
  await act(async () => {
    typeInto(name, 'filesystem')
    typeInto(command, 'npx')
  })
  await act(async () => { button(container, '保存').click() })
  await flush()
  const saved = calls.find(call => call.op === 'save')
  assert.ok(saved, 'saving must call the settings client')
  assert.equal(saved.next.mcp.filesystem.transport, 'stdio')
  assert.equal(saved.next.mcp.filesystem.command, 'npx')
  assert.equal(saved.next.mcp.filesystem.enabled, true)
  assert.equal(saved.expectedVersion, 'v1')
  await act(async () => { root.unmount() })
})

test('the market manager lists what is installed and can switch it off', async () => {
  settingsTabStore.set('market')
  const settings = {
    version: 1,
    mcp: { filesystem: { transport: 'stdio', command: 'npx', enabled: true } },
    skills: { enabled: {} },
  }
  const skills = [{
    name: 'release-checklist', title: 'Release checklist', description: 'Ship without forgetting a step.',
    path: '.dsh-coder/skills/release-checklist/SKILL.md', enabled: true, bytes: 42,
  }]
  const { root, calls, container } = await render({ settings, skills })
  await act(async () => { button(container, '管理').click() })
  await flush()
  assert.ok(container.textContent.includes('管理已安装的技能'), 'the manager explains itself')
  assert.ok(container.textContent.includes('release-checklist'), 'installed skills are listed')
  const skillSwitch = container.querySelector('[role="switch"][aria-label="停用 release-checklist"]')
  assert.ok(skillSwitch, 'each skill carries its switch')
  await act(async () => { skillSwitch.click() })
  await flush()
  const saved = calls.find(call => call.op === 'save')
  assert.equal(saved.next.skills.enabled['release-checklist'], false, 'switching off lands in the document')
  // The MCP tab lists the configured servers, not a catalog.
  const mcpTab = [...container.querySelectorAll('[role="tab"]')].find(node => node.textContent.trim().startsWith('MCP'))
  assert.ok(mcpTab, 'the manager has an MCP tab')
  await act(async () => { mcpTab.click() })
  await flush()
  assert.ok(container.textContent.includes('filesystem'), 'configured servers are listed')
  await act(async () => { root.unmount() })
})

test('the rule list filters and marks the instruction chain read-only', async () => {
  settingsTabStore.set('rules')
  const rules = [
    {
      id: '/repo/AGENTS.md', label: 'AGENTS.md', scope: 'project', path: 'AGENTS.md', absolutePath: '/repo/AGENTS.md',
      text: '# Rules\n', writable: false, bytes: 8, truncated: false, version: null,
    },
    {
      id: '.dsh-coder/rules/release.md', label: 'release.md', scope: 'coder-rules', path: '.dsh-coder/rules/release.md',
      absolutePath: '/repo/.dsh-coder/rules/release.md', text: '# Release\n', writable: true, bytes: 10, truncated: false, version: 'r1',
    },
  ]
  const { root, container } = await render({ rules })
  assert.ok(container.textContent.includes('只读'), 'the instruction chain carries a read-only badge')
  assert.ok(container.textContent.includes('可编辑'))
  const search = container.querySelector('.dc-set-toolbar input[type="search"]')
  await act(async () => { typeInto(search, 'release') })
  const rows = [...container.querySelectorAll('.dc-set-row-single')]
  assert.equal(rows.length, 1, 'search narrows the merged list')
  assert.ok(rows[0].textContent.includes('release.md'))
  await act(async () => { root.unmount() })
})

test('the chat header gear opens Coder Settings instead of the shipped dialog', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const opened = []
  await act(async () => {
    root.render(React.createElement(ChatPane, {
      title: '示例会话',
      onWorkspaceSelected: () => {},
      onNewSession: () => {},
      onOpenSession: () => {},
      onOpenSettings: () => { opened.push(true) },
    }))
  })
  const gear = container.querySelector('button[aria-label="Coder 设置"]')
  assert.ok(gear, 'the header must keep a settings entry')
  await act(async () => { gear.click() })
  assert.deepEqual(opened, [true], 'the gear belongs to the coder dialog')
  await act(async () => { root.unmount() })
})

test('the merged market browses both catalogs and installs', async () => {
  settingsTabStore.set('mcp')
  const entries = [{
    id: 'com.example/files',
    kind: 'mcp',
    name: 'Example Files',
    slug: 'files',
    description: 'Filesystem tools for tests.',
    version: '1.0.0',
    source: 'MCP Registry',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'example-files-mcp'],
    env: [{ name: 'ROOT', required: true, secret: false }],
  }]
  const { root, calls, container } = await render({ marketEntries: entries })
  await act(async () => { navItem(container, '市场').click() })
  await flush()
  assert.ok(calls.some(call => call.op === 'market' && call.kind === 'skill'), 'the merged market opens on skills')

  const mcpTab = [...container.querySelectorAll('.dc-set-market-tabs button')].find(node => node.textContent?.trim() === 'MCP')
  assert.ok(mcpTab, 'the market page switches between skills and MCP')
  await act(async () => { mcpTab.click() })
  await flush()
  assert.ok(calls.some(call => call.op === 'market' && call.kind === 'mcp'), 'the MCP tab reads the MCP catalog')
  assert.ok(container.textContent.includes('Example Files'))

  const install = [...container.querySelectorAll('.dc-set-mcard .dc-set-btn')]
    .find(node => node.textContent?.trim() === '安装')
  assert.ok(install, 'the card offers an install action')
  await act(async () => { install.click() })
  await flush()
  const installed = calls.find(call => call.op === 'install')
  assert.equal(installed.kind, 'mcp')
  assert.equal(installed.id, 'com.example/files')
  await act(async () => { root.unmount() })
})

test('a docked panel fills its host and opens rows as sub-pages', async () => {
  settingsTabStore.set('mcp')
  const settings = {
    version: 1,
    mcp: { files: { transport: 'stdio', command: 'npx', enabled: true } },
    skills: { enabled: {} },
  }
  const { root, container } = await render({ settings, docked: true })
  assert.equal(container.querySelector('.dc-set-backdrop'), null, 'a docked panel has no modal backdrop')
  assert.ok(container.querySelector('.dc-set-dialog[data-docked="true"]'), 'the panel fills the editor column')
  assert.ok(container.querySelector('.dc-set-nav'), 'the navigation rail is part of the surface')
  assert.ok(container.querySelector('.dc-set-page-head').textContent.includes('MCP 服务器'))

  await act(async () => { container.querySelector('.dc-set-row-main').click() })
  assert.ok(container.querySelector('.dc-set-subhead').textContent.includes('files'), 'the row opens the editor sub-page')

  await act(async () => { container.querySelector('button[aria-label="返回服务器列表"]').click() })
  assert.ok(container.querySelector('.dc-set-page-head'), 'back returns to the list page')
  await act(async () => { root.unmount() })
})
