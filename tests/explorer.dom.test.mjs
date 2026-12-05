/**
 * Explorer DOM checks.
 *
 * The client bundle only ships as a plugin entry, so this test compiles the
 * explorer components to a throwaway directory and drives them with real React
 * + jsdom. It covers the paths a browser would exercise: lazy directory
 * expansion, opening a file, type-to-filter, the new-file/rename flows, the
 * context menu and the Open Editors bridge.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/explorer/Explorer.tsx',
    '--outDir', '.test-build',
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
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle']) {
  globalThis[key] = dom.window[key]
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { act } = React
const { createRoot } = await import('react-dom/client')
const { Explorer } = await import(new URL('../.test-build/explorer/Explorer.js', import.meta.url).href)
const { OpenEditors } = await import(new URL('../.test-build/explorer/OpenEditors.js', import.meta.url).href)
const { changesOf, editorScopeOf, markChanged, tabsOf, dirtyTabsOf, provideEditorBridge } = await import(new URL('../.test-build/store.js', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

const tree = {
  '.': [
    { name: 'src', type: 'directory' },
    { name: 'README.md', type: 'file' },
    { name: '.hidden', type: 'file' },
  ],
  src: [
    { name: 'main.ts', type: 'file' },
    { name: 'lib', type: 'directory' },
  ],
  'src/lib': [{ name: 'util.ts', type: 'file' }],
}

/** Fresh call log plus a runtime stub over the tree above. */
function harness(sessionId, overrides = {}) {
  const calls = { list: [], read: [], open: [], error: [], write: [], rename: [], mkdir: [], remove: [], copy: [] }
  const runtime = {
    files: {
      root: async () => '/repo',
      list: async (_session, path) => { calls.list.push(path); return { path, entries: tree[path] ?? [] } },
      read: async (_session, path) => { calls.read.push(path); return { path, text: `// ${path}`, version: 'v1' } },
      watch: () => () => {},
      write: async (_s, path, text) => { calls.write.push([path, text]); return { version: 'v2' } },
      mkdir: async (_s, path) => { calls.mkdir.push(path) },
      remove: async (_s, path) => { calls.remove.push(path) },
      rename: async (_s, src, dst) => { calls.rename.push([src, dst]) },
      copy: async (_s, src, dst) => { calls.copy.push([src, dst]) },
    },
  }
  const container = document.getElementById('root')
  container.replaceChildren()
  const root = createRoot(container)
  const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }
  const click = async (node) => {
    await act(async () => { node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
    await flush()
  }
  const setValue = async (input, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')
    await act(async () => {
      descriptor.set.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
  }
  const props = {
    runtime,
    sessionId,
    rootPath: '/repo',
    selectedPath: undefined,
    onOpen: path => calls.open.push(path),
    onError: message => calls.error.push(message),
    ...overrides,
  }
  const render = async (element = React.createElement(Explorer, props)) => {
    await act(async () => { root.render(element) })
    await flush()
    return props
  }
  return { calls, runtime, container, root, render, flush, click, setValue }
}

const rowByText = (container, text) =>
  [...container.querySelectorAll('.dc-row')].find(row => row.textContent.trim() === text)

test('directories expand lazily and files open', async () => {
  const h = harness('s1')
  await h.render()
  assert.ok(h.container.querySelector('.dc-explorer-title'), 'title bar missing')
  assert.ok(rowByText(h.container, 'repo'), 'root folder row missing')
  assert.deepEqual(h.calls.list, ['.'], 'root loads once')

  await h.click(rowByText(h.container, 'src'))
  assert.ok(h.calls.list.includes('src'), 'directory click must load it')
  assert.ok(rowByText(h.container, 'main.ts'), 'expanded directory renders children')

  await h.click(rowByText(h.container, 'main.ts'))
  assert.deepEqual(h.calls.open, ['src/main.ts'], 'file click opens the path')

  assert.equal(rowByText(h.container, '.hidden'), undefined, 'hidden names stay out by default')
  h.root.unmount()
})

test('a file the agent creates reloads the folder it landed in', async () => {
  const h = harness('s-refresh')
  await h.render()
  await h.click(rowByText(h.container, 'src'))
  const before = h.calls.list.filter(path => path === 'src').length
  // The workspace watcher never sees the agent's own writes, so the polled
  // change set is what has to bring a new file onto the tree.
  await act(async () => { markChanged(editorScopeOf('s-refresh', '/repo'), 'src/mul.c', 'added') })
  await h.flush()
  assert.equal(h.calls.list.filter(path => path === 'src').length, before + 1,
    'the folder holding the new path is listed again')
  h.root.unmount()
})

test('type-to-filter highlights, counts and clears', async () => {
  const h = harness('s2')
  await h.render()
  await h.click(rowByText(h.container, 'src'))
  const host = h.container.querySelector('.dc-tree')

  await act(async () => { host.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'l', bubbles: true })) })
  assert.ok(h.container.querySelector('.dc-find'), 'filter bar appears')
  assert.ok(h.container.querySelector('.dc-hit'), 'matched run is marked')
  assert.ok(h.container.querySelector('.dc-badge'), 'parent directory carries a match count')

  await act(async () => { host.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  assert.equal(h.container.querySelector('.dc-find'), null, 'Escape clears the filter')
  assert.ok(rowByText(h.container, 'README.md'), 'rows return after clearing')
  h.root.unmount()
})

test('new file, rename and the more menu reach the host', async () => {
  const h = harness('s3')
  const props = await h.render()
  props.selectedPath = 'README.md'

  await h.click(h.container.querySelector('[aria-label="新建文件"]'))
  const form = h.container.querySelector('.dc-inline-form input')
  assert.ok(form, 'new-file form appears')
  await h.setValue(form, 'notes.md')
  await act(async () => {
    h.container.querySelector('.dc-inline-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await h.flush()
  assert.deepEqual(h.calls.write, [['notes.md', '']], 'new file calls write')

  await h.click(h.container.querySelector('[aria-label="更多"]'))
  assert.ok(h.container.querySelector('.dc-menu'), 'more menu opens')
  await h.click(h.container.querySelector('.dc-menu-item'))
  assert.equal(h.container.querySelector('.dc-menu'), null, 'menu closes after a choice')

  const readme = rowByText(h.container, 'README.md')
  await act(async () => {
    readme.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
  })
  const ctx = h.container.querySelector('.dc-ctxmenu')
  assert.ok(ctx, 'context menu opens')
  await h.click([...ctx.querySelectorAll('.dc-ctxmenu-item')].find(item => item.textContent.includes('重命名')))
  const input = h.container.querySelector('.dc-rename-input')
  assert.ok(input, 'rename input appears')
  await h.setValue(input, 'GUIDE.md')
  await act(async () => { input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  await h.flush()
  assert.deepEqual(h.calls.rename, [['README.md', 'GUIDE.md']], 'rename reaches the host')
  h.root.unmount()
})

test('Open Editors starts hidden and follows the view option', async () => {
  const h = harness('s5', { rootPath: '/repo/s5' })
  tabsOf('/repo/s5').set({ paths: ['src/main.ts'], active: 'src/main.ts' })
  await h.render()

  assert.equal(h.container.querySelector('.dc-section'), null, 'Open Editors is off by default')

  await h.click(h.container.querySelector('[aria-label="更多"]'))
  const option = [...h.container.querySelectorAll('.dc-menu-item')]
    .find(item => item.textContent.includes('打开的编辑器'))
  assert.ok(option, 'the view option sits in the more menu')
  assert.equal(option.getAttribute('aria-checked'), 'false', 'the option starts unchecked')

  await h.click(option)
  const section = h.container.querySelector('.dc-section')
  assert.ok(section, 'enabling the option reveals Open Editors')
  assert.ok(section.textContent.includes('main.ts'), 'the section lists the open tab')
  h.root.unmount()
})

test('Open Editors lists tabs and drives the editor bridge', async () => {
  const h = harness('s4', { rootPath: '/repo/s4' })
  tabsOf('/repo/s4').set({ paths: ['src/main.ts'], active: 'src/main.ts' })
  dirtyTabsOf('/repo/s4').set(new Set(['src/main.ts']))
  const opened = []
  let closedAll = 0
  provideEditorBridge('/repo/s4', { open: path => opened.push(path), close: () => {}, closeAll: () => { closedAll += 1 } })

  await h.render(React.createElement('div', null,
    React.createElement(OpenEditors, { sessionId: 's4', rootPath: '/repo/s4' }),
    React.createElement(Explorer, {
      runtime: h.runtime,
      sessionId: 's4',
      rootPath: '/repo/s4',
      selectedPath: 'src/main.ts',
      onOpen: () => {},
      onError: () => {},
    }),
  ))

  const section = h.container.querySelector('.dc-section')
  assert.ok(section, 'Open Editors section missing')
  assert.equal(section.querySelector('.dc-row-dot')?.getAttribute('aria-label'), '未保存', 'dirty marker missing')

  await h.click(section.querySelector('.dc-row-editor'))
  assert.deepEqual(opened, ['src/main.ts'], 'row click asks the editor to open')

  await h.click(section.querySelector('[aria-label="全部关闭"]'))
  assert.equal(closedAll, 1, 'close-all reaches the editor bridge')
  h.root.unmount()
})

test('file menu reveals, opens a terminal, quotes and copies both paths', async () => {
  // macOS reads the reveal action as Finder; other platforms say file manager.
  document.documentElement.dataset.platform = 'darwin'
  const h = harness('s6')
  const copied = []
  const revealed = []
  const chatted = []
  const terminals = []
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    value: { writeText: async (text) => { copied.push(text) } },
    configurable: true,
  })
  h.runtime.canReveal = async () => true
  h.runtime.reveal = async (path) => { revealed.push(path); return true }
  h.runtime.addToChat = (_session, fragment) => { chatted.push(fragment); return true }
  h.runtime.files.absolute = async (_session, path) => path === '.' ? '/repo' : `/repo/${path}`

  await h.render(React.createElement(Explorer, {
    runtime: h.runtime,
    sessionId: 's6',
    rootPath: '/repo',
    selectedPath: undefined,
    onOpen: () => {},
    onOpenTerminal: path => terminals.push(path),
    onError: () => {},
  }))

  const openMenu = async (text) => {
    const row = rowByText(h.container, text)
    await act(async () => {
      row.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
    })
    return [...h.container.querySelectorAll('.dc-ctxmenu-item')]
  }
  const item = (items, label) => items.find(candidate => candidate.textContent.includes(label))

  let items = await openMenu('README.md')
  const labels = items.map(candidate => candidate.textContent.trim())
  for (const label of ['在 Finder 中显示', '在集成终端中打开', '添加到对话', '复制路径', '复制相对路径']) {
    assert.ok(labels.includes(label), `${label} missing from the file menu: ${labels.join(', ')}`)
  }

  await h.click(item(items, '在 Finder 中显示'))
  assert.deepEqual(revealed, ['/repo/README.md'], 'reveal gets the absolute Host path')

  items = await openMenu('README.md')
  await h.click(item(items, '在集成终端中打开'))
  assert.deepEqual(terminals, ['.'], 'a file opens the terminal on its folder')

  items = await openMenu('README.md')
  await h.click(item(items, '添加到对话'))
  assert.equal(chatted.length, 1, 'the file reaches the composer')
  assert.equal(chatted[0].path, 'README.md')
  assert.equal(chatted[0].text, '', 'a file reference carries the path, not the buffer')
  assert.equal(chatted[0].mode, 'reference', 'the composer shows it as an @path chip')

  items = await openMenu('README.md')
  await h.click(item(items, '复制路径'))
  items = await openMenu('README.md')
  await h.click(item(items, '复制相对路径'))
  assert.deepEqual(copied, ['/repo/README.md', 'README.md'], 'both path flavors are copied')

  items = await openMenu('src')
  const dirLabels = items.map(candidate => candidate.textContent.trim())
  assert.ok(dirLabels.includes('新建文件…'), 'directories keep the create actions')
  assert.ok(dirLabels.includes('在集成终端中打开'), 'directories open the terminal on themselves')
  assert.ok(dirLabels.includes('添加到对话'), 'directories can be quoted into the composer')

  items = await openMenu('src')
  await h.click(item(items, '添加到对话'))
  assert.equal(chatted.length, 2, 'the folder reaches the composer')
  assert.equal(chatted[1].path, 'src')
  assert.equal(chatted[1].kind, 'directory', 'the folder fragment is flagged as a directory')
  assert.equal(chatted[1].text, '', 'a folder reference reads no listing up front')
  assert.equal(chatted[1].mode, 'reference', 'the composer shows it as an @folder chip')

  items = await openMenu('src')
  await h.click(item(items, '在集成终端中打开'))
  assert.deepEqual(terminals, ['.', 'src'], 'a directory opens the terminal on itself')
  h.root.unmount()
})

test('right-clicking with nothing selected still opens the root menu', async () => {
  const h = harness('s7')
  await h.render()

  const rightClick = async (node) => {
    await act(async () => {
      node.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 40 }))
    })
    return h.container.querySelector('.dc-ctxmenu')
  }

  const scroll = h.container.querySelector('.dc-explorer-scroll')
  assert.ok(scroll, 'scroll container missing')
  let ctx = await rightClick(scroll)
  assert.ok(ctx, 'blank space below the rows opens a menu')
  let labels = [...ctx.querySelectorAll('.dc-ctxmenu-item')].map(node => node.textContent.trim())
  assert.ok(labels.includes('新建文件…'), `blank-space menu offers the root actions: ${labels.join(', ')}`)

  const rootRow = h.container.querySelector('.dc-row-root')
  ctx = await rightClick(rootRow)
  assert.ok(ctx, 'the root folder row opens a menu')
  labels = [...ctx.querySelectorAll('.dc-ctxmenu-item')].map(node => node.textContent.trim())
  assert.ok(labels.includes('新建文件夹…'), `root row menu offers the root actions: ${labels.join(', ')}`)

  // A right-click on a row must keep targeting that row, not the fallback.
  ctx = await rightClick(rowByText(h.container, 'README.md'))
  assert.ok(ctx, 'row menus still open')
  labels = [...ctx.querySelectorAll('.dc-ctxmenu-item')].map(node => node.textContent.trim())
  assert.ok(labels.includes('重命名'), `the row menu belongs to the file: ${labels.join(', ')}`)
  assert.ok(!labels.includes('新建文件…'), 'the file menu does not fall back to the root menu')
  h.root.unmount()
})

test('only files the agent wrote carry a decoration', async () => {
  // The store holds what the Host recorded from the agent's file tools; a file
  // that merely exists in the folder is not in it and stays plain.
  changesOf('/repo').set(new Map([['README.md', 'modified']]))
  const h = harness('colors')
  await h.render()

  const byText = text => [...h.container.querySelectorAll('.dc-row-name')].find(node => node.textContent === text)
  assert.equal(byText('README.md')?.getAttribute('data-change'), 'modified', 'the agent file keeps its decoration')
  assert.equal(h.container.querySelectorAll('.dc-row-name[data-change]').length, 1, 'untouched files stay plain')
  assert.equal(h.container.querySelectorAll('.dc-row-change').length, 1, 'only the agent file carries a letter')
  const badge = h.container.querySelector('.dc-row-change')
  assert.equal(badge?.textContent, 'M')
  assert.equal(badge?.getAttribute('aria-label'), '已修改（未提交）')
  h.root.unmount()
  changesOf('/repo').set(new Map())
})

assert.ok(existsSync(root), 'project root resolves')
