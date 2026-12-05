/**
 * Editor column DOM checks.
 *
 * `src/client/editor/EditorArea.tsx` is the tabbed Monaco surface. It cannot be
 * loaded from the built bundle (that is a plugin entry, not a component), so the
 * test compiles only what the column needs into a throwaway directory and drives
 * it with real React + jsdom. Monaco itself is replaced by `monaco-mock.mjs`
 * through the resolution hook in `monaco-loader.mjs`.
 *
 * Covered here: one editor instance per Session, file text landing in the model,
 * the tab strip switching buffers, unsaved text surviving a round trip through
 * another tab, and Cmd/Ctrl+S writing the buffer (not the stale disk text).
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { register } from 'node:module'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

register(new URL('./monaco-loader.mjs', import.meta.url).href)

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-editor', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/editor/EditorArea.tsx',
    '--outDir', '.test-build-editor',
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
for (const key of ['window', 'document', 'HTMLElement', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'Blob', 'getComputedStyle']) {
  globalThis[key] = dom.window[key]
}
globalThis.localStorage = dom.window.localStorage
globalThis.self = dom.window
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
URL.createObjectURL = () => 'blob:monaco-worker'
globalThis.Worker = class { terminate() {} }

const React = (await import('react')).default
const { act } = React
const { createRoot } = await import('react-dom/client')
const { EditorArea } = await import(new URL('../.test-build-editor/editor/EditorArea.js', import.meta.url).href)
const { dismissChanges, dismissedOf, editorScopeOf, markChanged, SETTINGS_TAB, tabsOf } = await import(new URL('../.test-build-editor/store.js', import.meta.url).href)
// Same URL the resolution hook hands to the editor, so this is the live module.
const { instances, themes } = await import(new URL('./monaco-mock.mjs', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

/** Mount the editor column over a stub runtime and return its drivers. */
function harness(sessionId, contents, options = {}) {
  const calls = { read: [], write: [], list: [], media: [], notice: [], chat: [] }
  // Watchers stay inert until a test fires one, the way the Host pushes a
  // write that landed outside the editor.
  const watchers = new Map()
  const versions = new Map()
  const runtime = {
    files: {
      watch: (_session, path, onChange) => {
        watchers.set(path, onChange)
        return () => { watchers.delete(path) }
      },
      read: async (_session, path) => {
        calls.read.push(path)
        // Every read reports a new version, so a re-read after an agent write
        // is distinguishable from the version the editor loaded.
        const version = `v${(versions.get(path) ?? 0) + 1}`
        versions.set(path, (versions.get(path) ?? 0) + 1)
        return { path, text: contents[path], version }
      },
      write: async (_session, path, text, version) => {
        calls.write.push([path, text, version])
        return { version: 'v2' }
      },
      media: async (_session, path) => {
        calls.media.push(path)
        const text = contents[path] ?? ''
        return { mime: 'image/svg+xml', dataUrl: `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`, bytes: text.length }
      },
      list: async (_session, path) => {
        calls.list.push(path)
        return { path, entries: options.list?.[path] ?? [] }
      },
      // The Host keeps the text the first agent write replaced, which is what
      // lets a file that was closed at write time open into the review.
      baseline: async (_session, path) => options.baselines?.[path] ?? null,
    },
  }
  if (options.chat !== false) {
    runtime.addToChat = (id, fragment) => {
      calls.chat.push([id, fragment])
      return true
    }
  }
  // The editor column is scoped by workspace, so every harness needs a root;
  // the default keeps each test in its own scope.
  const root = options.root ?? `/repo/${sessionId}`
  const container = document.getElementById('root')
  container.replaceChildren()
  const reactRoot = createRoot(container)
  const flush = async () => {
    await act(async () => { for (let tick = 0; tick < 3; tick += 1) await Promise.resolve() })
  }
  const render = async (openTarget) => {
    await act(async () => {
      reactRoot.render(React.createElement(EditorArea, {
        runtime,
        sessionId,
        rootPath: root,
        openTarget,
        onError: message => { throw new Error(message) },
        onNotice: message => calls.notice.push(message),
        onFileChanged: () => {},
        onCursor: () => {},
        onActivePath: () => {},
      }))
    })
    await flush()
  }
  const click = async (node) => {
    assert.ok(node, 'element to click is missing')
    await act(async () => { node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
    await flush()
  }
  const keydown = async (key, modifiers = {}) => {
    await act(async () => {
      document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, ...modifiers }))
    })
    await flush()
  }
  const tabNames = () => [...container.querySelectorAll('.dc-tab-name')]
  const tabCloses = () => [...container.querySelectorAll('.dc-tab-close')]
  const unmount = async () => { await act(async () => { reactRoot.unmount() }) }
  /** Simulate the Host reporting that `path` changed on disk. */
  const writeExternally = async (path, text) => {
    contents[path] = text
    await act(async () => { await watchers.get(path)?.() })
    await flush()
  }
  return { calls, container, root, unmount, render, flush, click, keydown, tabNames, tabCloses, writeExternally, watchers }
}

test('one editor instance serves every tab and binds each file text', async () => {
  const contents = { 'src/a.ts': 'export const a = 1\n', 'src/b.ts': 'export const b = 2\n' }
  const h = harness('ed-tabs', contents)
  const before = instances.length

  await h.render()
  assert.equal(instances.length - before, 1, 'the session owns exactly one editor')
  const editor = instances.at(-1)
  assert.equal(editor.getModel(), null, 'no model is attached before a file opens')
  assert.ok(h.container.querySelector('.dc-empty'), 'the empty state explains what to do')

  const theme = themes.at(-1)
  assert.equal(theme?.id, 'dsh-coder', 'creating the editor registers the workbench theme')
  // Monaco parses theme colors through `Color.fromHex`, which silently returns
  // pure red for anything without a leading `#`.
  for (const [colorId, value] of Object.entries(theme.theme.colors)) {
    assert.match(value, /^#[0-9A-F]{6}(?:[0-9A-F]{2})?$/, `${colorId} must be a #-prefixed color`)
  }
  for (const rule of theme.theme.rules) {
    assert.match(rule.foreground, /^#[0-9A-F]{6}$/, `token ${rule.token} must be a #-prefixed color`)
  }

  await h.render({ path: 'src/a.ts', nonce: 1 })
  assert.deepEqual(h.calls.read, ['src/a.ts'], 'opening reads the file once')
  assert.equal(editor.getModel()?.getValue(), contents['src/a.ts'], 'the model holds the file text')
  assert.deepEqual(tabsOf(h.root).getSnapshot().paths, ['src/a.ts'])
  assert.equal(h.container.querySelectorAll('.dc-tab').length, 1, 'one tab is rendered')
  assert.equal(h.container.querySelector('.dc-tab')?.getAttribute('data-active'), 'true')
  assert.equal(h.container.querySelector('.dc-empty'), null, 'the empty state is gone')

  await h.render({ path: 'src/b.ts', nonce: 2 })
  assert.equal(editor.getModel()?.getValue(), contents['src/b.ts'], 'the second file shows its own text')
  assert.deepEqual(tabsOf(h.root).getSnapshot().paths, ['src/a.ts', 'src/b.ts'])
  assert.equal(instances.length - before, 1, 'a second file reuses the instance')

  await h.click(h.tabNames()[0])
  assert.equal(tabsOf(h.root).getSnapshot().active, 'src/a.ts', 'the tab strip activates the clicked tab')
  assert.equal(editor.getModel()?.getValue(), contents['src/a.ts'], 'switching back restores the first file')

  await h.click(h.tabCloses()[1])
  assert.deepEqual(tabsOf(h.root).getSnapshot().paths, ['src/a.ts'], 'closing drops the tab')
  await h.unmount()
})

test('unsaved text survives tab switches and Cmd/Ctrl+S saves the buffer', async () => {
  const contents = { 'x.ts': 'const x = 1\n', 'y.ts': 'const y = 2\n' }
  const h = harness('ed-save', contents)

  await h.render({ path: 'x.ts', nonce: 1 })
  const editor = instances.at(-1)
  await h.render({ path: 'y.ts', nonce: 2 })
  assert.equal(editor.getModel()?.getValue(), contents['y.ts'])

  await h.click(h.tabNames()[0])
  const model = editor.getModel()
  assert.equal(model?.getValue(), contents['x.ts'])

  await act(async () => {
    model.setValue('const x = 42\n')
    editor.emitContent()
  })
  await h.flush()
  assert.ok(h.container.querySelector('.dc-tab-dirty'), 'an edited buffer marks its tab dirty')

  await h.click(h.tabNames()[1])
  assert.equal(editor.getModel()?.getValue(), contents['y.ts'], 'the other tab is untouched')
  await h.click(h.tabNames()[0])
  assert.equal(editor.getModel()?.getValue(), 'const x = 42\n', 'unsaved text survives the round trip')

  await h.keydown('s', { ctrlKey: true })
  assert.deepEqual(h.calls.write, [['x.ts', 'const x = 42\n', 'v1']], 'save writes the buffer, not the disk copy')
  assert.equal(h.container.querySelector('.dc-tab-dirty'), null, 'saving clears the dirty mark')
  assert.deepEqual(h.calls.notice, ['已保存 x.ts'])
  await h.unmount()
})

test('the editor context menu adds the selected lines to the conversation', async () => {
  const contents = { 'src/editor.ts': 'const a = 1\nconst b = 2\nconst c = 3\n' }
  const h = harness('ed-chat', contents)
  await h.render({ path: 'src/editor.ts', nonce: 1 })
  const editor = instances.at(-1)

  const action = editor.actions.find(candidate => candidate.id === 'dsh-coder.add-to-chat')
  assert.ok(action, 'the editor registers the add-to-chat action')
  assert.equal(action.label, '添加到对话')
  assert.equal(action.precondition, 'editorHasSelection', 'the action only shows while text is selected')

  // A bare caret is not a selection, so nothing reaches the composer.
  editor.setSelection({ startLineNumber: 2, startColumn: 1, endLineNumber: 2, endColumn: 1 })
  await act(async () => { action.run() })
  assert.deepEqual(h.calls.chat, [], 'an empty selection adds nothing')

  editor.setSelection({ startLineNumber: 2, startColumn: 1, endLineNumber: 3, endColumn: 12 })
  await act(async () => { action.run() })
  assert.deepEqual(h.calls.chat, [['ed-chat', {
    path: 'src/editor.ts',
    startLine: 2,
    endLine: 3,
    text: 'const b = 2\nconst c = 3',
  }]], 'the selection travels with its path and line range')
  await h.unmount()
})

test('breadcrumbs switch files, reframe the language and preview Markdown safely', async () => {
  const contents = {
    'docs/guide.md': '# Guide\n\nA **bold** line.\n\n<script>alert(1)</script>\n',
    'docs/notes.md': '# Notes\n',
    'docs/img/readme.md': '# Image notes\n',
  }
  const h = harness('ed-crumbs', contents, {
    list: {
      docs: [{ name: 'notes.md', type: 'file' }, { name: 'guide.md', type: 'file' }, { name: 'img', type: 'directory' }],
      'docs/img': [{ name: 'readme.md', type: 'file' }],
    },
  })
  await h.render({ path: 'docs/guide.md', nonce: 1 })

  const crumbs = [...h.container.querySelectorAll('.dc-crumb-item')].map(node => node.textContent)
  assert.deepEqual(crumbs, ['docs', 'guide.md'], 'the active path is split into segments')

  // Markdown opens rendered by default, so a README is readable without
  // hunting for the toggle; the same toggle swaps back to the source.
  const toggle = (label) => [...h.container.querySelectorAll('.dc-iconbtn')]
    .find(node => node.textContent.includes(label))
  assert.ok(toggle('源码'), 'a Markdown file starts in the rendered view')
  let body = h.container.querySelector('.dc-preview-body')
  assert.ok(body, 'the preview covers the editor')
  assert.equal(body.querySelector('h1')?.textContent, 'Guide')
  assert.equal(body.querySelector('strong')?.textContent, 'bold')
  assert.equal(body.querySelector('script'), null, 'raw HTML never reaches the DOM')
  assert.ok(body.textContent.includes('<script>'), 'the payload shows as text instead')

  await h.click(toggle('源码'))
  assert.equal(h.container.querySelector('.dc-preview-body'), null, 'the toggle reveals the source')
  await h.click(toggle('预览'))
  body = h.container.querySelector('.dc-preview-body')
  assert.ok(body, 'the toggle renders the document again')

  // Typing refreshes the preview while it is open.
  await act(async () => {
    const model = instances.at(-1).getModel()
    model.setValue('# Guide\n\nupdated line\n')
    instances.at(-1).emitContent()
  })
  await h.flush()
  assert.ok(h.container.querySelector('.dc-preview-body')?.textContent.includes('updated line'), 'the preview follows the buffer')

  await h.click(toggle('源码'))

  // A segment lists its own directory; directories drill down, files open.
  await h.click([...h.container.querySelectorAll('.dc-crumb-item')][1])
  const rows = () => [...h.container.querySelectorAll('.dc-crumb-row')]
  assert.deepEqual(rows().map(node => node.textContent), ['img', 'guide.md', 'notes.md'], 'the picker sorts directories first')
  await h.click(rows().find(node => node.textContent === 'img'))
  await h.flush()
  assert.deepEqual(rows().map(node => node.textContent), ['上一级', 'readme.md'], 'the picker drills into a directory')
  await h.click(rows().find(node => node.textContent === '上一级'))
  assert.deepEqual(rows().map(node => node.textContent), ['img', 'guide.md', 'notes.md'], '上一级 returns to the segment directory')
  await h.click(rows().find(node => node.textContent === 'notes.md'))
  assert.equal(tabsOf(h.root).getSnapshot().active, 'docs/notes.md', 'picking a file opens it as a tab')
  assert.equal(instances.at(-1).getModel()?.getValue(), contents['docs/notes.md'])

  // The language picker retags the model without touching the file.
  const languageButton = () => [...h.container.querySelectorAll('.dc-iconbtn')]
    .find(node => ['Markdown', 'TypeScript'].some(label => node.textContent === label))
  await h.click(languageButton())
  const option = [...h.container.querySelectorAll('.dc-lang-menu .dc-menu-item')]
    .find(node => node.textContent.trim() === 'TypeScript')
  assert.ok(option, 'the language menu lists TypeScript')
  await h.click(option)
  assert.equal(instances.at(-1).getModel()?.language, 'typescript', 'the model takes the new language')
  assert.equal(languageButton()?.textContent, 'TypeScript', 'the bar shows the new mode')
  await h.unmount()
})

test('switching between two Markdown tabs repaints the preview with the new file', async () => {
  const contents = {
    'CONTRIBUTING.md': '# Contributing\n\nThank you for your interest.\n',
    'CONTRIBUTING.zh.md': '# 贡献\n\n感谢你愿意为 DeepSeek Harness 作出贡献！\n',
  }
  const h = harness('ed-preview-switch', contents)
  await h.render({ path: 'CONTRIBUTING.md', nonce: 1 })
  assert.equal(h.container.querySelector('.dc-preview-body h1')?.textContent, 'Contributing')

  // Both tabs stay in the rendered view, so nothing but the model switch can
  // refresh the preview: the old text used to survive until the next keystroke.
  await h.render({ path: 'CONTRIBUTING.zh.md', nonce: 2 })
  assert.equal(h.container.querySelector('.dc-preview-body h1')?.textContent, '贡献', 'the preview follows the active tab')
  assert.ok(h.container.querySelector('.dc-preview-body')?.textContent.includes('感谢你愿意'), 'the body is the new buffer')
  await h.unmount()
})

test('a workspace root that resolves late takes the open files with it', () => {
  // The workbench can open before the root is known; the column starts under a
  // placeholder key and must not lose what was opened once the root arrives.
  const placeholder = editorScopeOf('late-scope', '')
  assert.match(placeholder, /^session:/, 'an unknown workspace gets a key of its own')
  tabsOf(placeholder).set({ paths: ['src/a.ts'], active: 'src/a.ts' })

  const scope = editorScopeOf('late-scope', '/repo/late')
  assert.equal(scope, '/repo/late', 'the column moves to its workspace key')
  assert.deepEqual(tabsOf(scope).getSnapshot().paths, ['src/a.ts'], 'the open file came along')
  assert.equal(tabsOf(scope).getSnapshot().active, 'src/a.ts', 'and stays the active tab')
  assert.deepEqual(tabsOf(placeholder).getSnapshot().paths, [], 'the placeholder keeps nothing')
})

test('another chat in the same workspace keeps the open files', async () => {
  const contents = { 'src/a.ts': 'export const a = 1\n' }
  const first = harness('chat-one', contents, { root: '/repo/shared' })
  await first.render({ path: 'src/a.ts', nonce: 1 })
  assert.deepEqual(first.tabNames().map(node => node.textContent), ['a.ts'])
  await first.unmount()

  // 新建会话: another Session, same folder. The column belongs to the folder, so
  // the tab, its text and its active state must all be there again.
  const second = harness('chat-two', contents, { root: '/repo/shared' })
  await second.render()
  assert.deepEqual(second.tabNames().map(node => node.textContent), ['a.ts'], 'the open file came along')
  assert.equal(second.calls.read.length, 1, 'its content is loaded into the fresh instance')
  assert.equal(second.container.querySelector('.dc-tab')?.getAttribute('data-active'), 'true')
  assert.equal(second.container.querySelector('.dc-tab-name')?.title, 'src/a.ts', 'the tab keeps its path')
  await second.unmount()
})

test('another workspace starts with an empty column', async () => {
  const contents = { 'src/a.ts': 'export const a = 1\n' }
  const first = harness('ws-one', contents, { root: '/repo/one' })
  await first.render({ path: 'src/a.ts', nonce: 1 })
  await first.unmount()

  const second = harness('ws-two', contents, { root: '/repo/two' })
  await second.render()
  assert.equal(second.tabNames().length, 0, 'a different folder has its own column')
  assert.ok(second.container.querySelector('.dc-empty'), 'and says so')
  await second.unmount()
})

test('an image tab paints the picture instead of its source text', async () => {
  const contents = { 'dsh-chat/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>\n', 'src/a.ts': 'const a = 1\n' }
  const h = harness('ed-image', contents)
  await h.render({ path: 'dsh-chat/icon.svg', nonce: 1 })
  const editor = instances.at(-1)

  assert.deepEqual(h.calls.media, ['dsh-chat/icon.svg'], 'the tab asks for the bytes, not the text')
  assert.deepEqual(h.calls.read, [], 'an image never goes through the text read')
  assert.equal(editor.getModel(), null, 'a picture owns no Monaco model')
  const image = h.container.querySelector('.dc-image img')
  assert.ok(image, 'the column shows the image')
  assert.match(image.getAttribute('src'), /^data:image\/svg\+xml;base64,/, 'the img points at the hosted bytes')
  assert.equal(image.getAttribute('alt'), 'icon.svg')
  assert.equal(h.container.querySelector('.dc-preview-body'), null, 'no rendered Markdown covers the picture')
  assert.equal(h.container.querySelector('.dc-lang'), null, 'a picture has no language mode')
  assert.equal(
    [...h.container.querySelectorAll('.dc-iconbtn')].some(node => node.getAttribute('aria-label') === '保存'),
    false,
    'a picture has nothing to save',
  )

  // Switching away detaches the picture and brings back the text buffer; the
  // way round does not re-read the file, so it paints from what it already has.
  await h.render({ path: 'src/a.ts', nonce: 2 })
  assert.equal(editor.getModel()?.getValue(), 'const a = 1\n', 'a text tab keeps its model')
  assert.equal(h.container.querySelector('.dc-image'), null, 'the picture leaves with its tab')
  await h.click(h.tabNames()[0])
  assert.ok(h.container.querySelector('.dc-image img'), 'returning to the tab paints it again')
  assert.equal(editor.getModel(), null, 'the text model is detached again')
  assert.deepEqual(h.calls.media, ['dsh-chat/icon.svg'], 'revisiting a tab reuses the loaded image')

  // Ctrl/Cmd+S on an image must not replace the file with an empty buffer.
  await h.keydown('s', { ctrlKey: true })
  assert.deepEqual(h.calls.write, [], 'saving a picture writes nothing')
  await h.unmount()
})

test('a composer that cannot take fragments reports it instead of dropping the text', async () => {
  const contents = { 'src/host.ts': 'export const host = true\n' }
  const h = harness('ed-chat-off', contents, { chat: false })
  await h.render({ path: 'src/host.ts', nonce: 1 })
  const editor = instances.at(-1)

  editor.setSelection({ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 25 })
  await act(async () => { editor.actions[0].run() })
  assert.deepEqual(h.calls.notice, ['无法添加到对话：当前会话的输入框不可用'])
  await h.unmount()
})
test('merging one hunk covers replacements, insertions and deletions', async () => {
  const { mergeHunk } = await import(new URL('../.test-build-editor/editor/ChangeReview.js', import.meta.url).href)
  const local = 'one\ntwo\nthree\nfour\n'
  const disk = 'one\nTWO\nthree\nfour\nfive\n'

  // Replace line 2.
  assert.equal(
    mergeHunk(local, disk, { originalStartLineNumber: 2, originalEndLineNumber: 2, modifiedStartLineNumber: 2, modifiedEndLineNumber: 2 }),
    'one\nTWO\nthree\nfour\n',
  )
  // Insert "five" after line 4 (the disk range is the new last line).
  assert.equal(
    mergeHunk(local, disk, { originalStartLineNumber: 4, originalEndLineNumber: 0, modifiedStartLineNumber: 5, modifiedEndLineNumber: 5 }),
    'one\ntwo\nthree\nfour\nfive\n',
  )
  // Delete line 2.
  assert.equal(
    mergeHunk(local, 'one\nthree\nfour\n', { originalStartLineNumber: 2, originalEndLineNumber: 2, modifiedStartLineNumber: 1, modifiedEndLineNumber: 0 }),
    'one\nthree\nfour\n',
  )
  // Insert at the very top of the file.
  assert.equal(
    mergeHunk(local, 'zero\none\ntwo\nthree\nfour\n', { originalStartLineNumber: 0, originalEndLineNumber: 0, modifiedStartLineNumber: 1, modifiedEndLineNumber: 1 }),
    'zero\none\ntwo\nthree\nfour\n',
  )
})

test('an agent write opens an inline review that can take one hunk', async () => {
  const contents = { 'src/app.ts': 'line 1\nline 2\nline 3\n' }
  const h = harness('ed-review-one', contents)
  await h.render({ path: 'src/app.ts', nonce: 1 })
  const editor = instances.at(-1)
  assert.equal(editor.getModel().getValue(), 'line 1\nline 2\nline 3\n')
  assert.equal(h.container.querySelector('.dc-review'), null, 'no review before anything is written')

  await h.writeExternally('src/app.ts', 'line 1\nline 2 changed\nline 3\n')
  assert.ok(h.container.querySelector('.dc-review'), 'the write opens a review over the editor')
  assert.equal(editor.getModel().getValue(), 'line 1\nline 2\nline 3\n', 'the buffer keeps the text the user last saw')
  assert.equal(h.container.querySelector('.dc-review-count')?.textContent, '1 处修改待确认')
  assert.ok(h.container.querySelector('.dc-tab-review'), 'the tab marks the pending review')

  const keep = h.container.querySelector('.dc-review-action[data-kind="keep"]')
  assert.ok(keep, 'a hover-revealed Keep action decides the hunk')
  await h.click(keep)

  assert.equal(editor.getModel().getValue(), 'line 1\nline 2 changed\nline 3\n', 'accepting the hunk merges the write')
  assert.equal(h.container.querySelector('.dc-review'), null, 'the review closes after the last hunk')
  assert.equal(h.container.querySelector('.dc-tab-review'), null)
  assert.equal(h.container.querySelector('.dc-tab-dirty'), null, 'a review decision never reads as an unsaved edit')
  assert.deepEqual(h.calls.write, [], 'accepting needs no write: the host already saved the file')
  await h.unmount()
})

test('undoing a hunk writes the buffer back over the agent write', async () => {
  const contents = { 'src/app.ts': 'line 1\nline 2\nline 3\n' }
  const h = harness('ed-review-undo', contents)
  await h.render({ path: 'src/app.ts', nonce: 1 })
  const editor = instances.at(-1)

  await h.writeExternally('src/app.ts', 'line 1\nline 2 changed\nline 3\n')
  assert.equal(h.container.querySelector('.dc-review-count')?.textContent, '1 处修改待确认')

  const undo = h.container.querySelector('.dc-review-action[data-kind="undo"]')
  assert.ok(undo, 'a hover-revealed Undo action decides the hunk')
  await h.click(undo)

  assert.equal(editor.getModel().getValue(), 'line 1\nline 2\nline 3\n', 'undo keeps the buffer text')
  assert.equal(h.container.querySelector('.dc-review'), null, 'the review closes after the last hunk')
  assert.equal(h.container.querySelector('.dc-tab-review'), null)
  assert.deepEqual(
    h.calls.write.at(-1),
    ['src/app.ts', 'line 1\nline 2\nline 3\n', 'v2'],
    'the write carries the version of the agent text it replaces',
  )
  await h.unmount()
})

test('a file the agent wrote while it was closed opens into the review', async () => {
  // sum.c: written by the agent before anyone opened it, so there is no buffer
  // to compare against. The Host's baseline makes the diff reviewable on open.
  const contents = { 'src/sum.c': 'int sum(int a, int b) {\n  return a + b;\n}\n' }
  const h = harness('ed-review-closed', contents, { baselines: { 'src/sum.c': '' } })
  markChanged(editorScopeOf('ed-review-closed', h.root), 'src/sum.c', 'added')

  await h.render({ path: 'src/sum.c', nonce: 1 })
  const review = h.container.querySelector('.dc-review')
  assert.ok(review, 'the file opens into the diff, not a plain buffer')
  assert.equal(h.container.querySelector('.dc-review-title')?.textContent, 'sum.c · Agent 修改')
  assert.equal(h.container.querySelector('.dc-review-count')?.textContent, '1 处修改待确认',
    'a new file shows its whole body as one added hunk')
  const buffer = instances.findLast(instance => instance.container.closest('.dc-review') === null)
  assert.equal(buffer.getModel().getValue(), '', 'the buffer starts on the pre-write text')
  const added = instances.findLast(instance => instance.container.closest('.dc-review') !== null)
  assert.equal(added.getModel().getValue(), contents['src/sum.c'],
    'an added file is shown as its disk text, without a removed side to diff')
  assert.equal(h.container.querySelector('.dc-tab-dirty'), null, 'the review is not an unsaved edit')

  // The proposal is editable, the way an inline AI edit can be refined by hand,
  // and a hand edit is written through on the spot rather than on a decision.
  const edited = contents['src/sum.c'].replace('return a + b;', 'return a + b; // 手动补充')
  await act(async () => { added.getModel().setValue(edited) })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)) })
  await h.flush()
  assert.deepEqual(h.calls.write.at(-1).slice(0, 2), ['src/sum.c', edited],
    'typing in the review lands on disk without pressing 保留')

  // The written text is now the review's proposal, so accepting writes nothing.
  const writes = h.calls.write.length
  await h.click([...h.container.querySelectorAll('.dc-review .dc-iconbtn')]
    .find(node => node.textContent.includes('全部接受')))
  await h.flush()
  assert.equal(h.container.querySelector('.dc-review'), null, 'accepting closes the review')
  assert.equal(h.calls.write.length, writes, 'an already written proposal needs no second write')

  // A dismissed path was already accepted: opening it later stays plain.
  await h.unmount()
  const kept = harness('ed-review-closed-kept', contents, { baselines: { 'src/sum.c': '' } })
  markChanged(editorScopeOf('ed-review-closed-kept', kept.root), 'src/sum.c', 'added')
  dismissedOf(editorScopeOf('ed-review-closed-kept', kept.root)).set(new Set(['src/sum.c']))
  await kept.render({ path: 'src/sum.c', nonce: 1 })
  assert.equal(kept.container.querySelector('.dc-review'), null, 'an accepted change never reopens')
  await kept.unmount()
})

test('accepting a file in the change list closes its review', async () => {
  const contents = { 'src/app.ts': 'a\nb\n' }
  const h = harness('ed-review-dismissed', contents)
  await h.render({ path: 'src/app.ts', nonce: 1 })
  const editor = instances.at(-1)
  await h.writeExternally('src/app.ts', 'a\nB\n')
  assert.ok(h.container.querySelector('.dc-review'), 'the agent write opens a review')

  // 保留 in the change list dismisses the path: the review was decided there,
  // so it must stop covering the editor and the buffer takes the kept text.
  await act(async () => {
    dismissChanges(editorScopeOf('ed-review-dismissed', h.root), ['src/app.ts'])
  })
  await h.flush()
  assert.equal(h.container.querySelector('.dc-review'), null, 'the accepted change is not reviewed again')
  assert.equal(editor.getModel().getValue(), 'a\nB\n', 'the buffer shows what was kept')
  await h.unmount()
})

test('the review header accepts or drops the whole agent write', async () => {
  const contents = { 'src/app.ts': 'a\nb\n' }
  const h = harness('ed-review-all', contents)
  await h.render({ path: 'src/app.ts', nonce: 1 })
  const editor = instances.at(-1)
  const header = (label) => [...h.container.querySelectorAll('.dc-review .dc-iconbtn')]
    .find(node => node.textContent.includes(label))

  await h.writeExternally('src/app.ts', 'a\nB\n')
  assert.equal(editor.getModel().getValue(), 'a\nb\n')
  await h.click(header('全部接受'))
  assert.equal(editor.getModel().getValue(), 'a\nB\n', 'the whole disk version lands in the buffer')
  assert.equal(h.container.querySelector('.dc-review'), null)

  await h.writeExternally('src/app.ts', 'a\nB\nc\n')
  await h.click(header('放弃全部'))
  await h.flush()
  // The write carries the version of the disk text being replaced (3rd read).
  assert.deepEqual(h.calls.write.at(-1), ['src/app.ts', 'a\nB\n', 'v3'], 'dropping the write restores the file on disk')
  assert.equal(editor.getModel().getValue(), 'a\nB\n')
  assert.equal(h.container.querySelector('.dc-review'), null)
  assert.equal(h.container.querySelector('.dc-tab-dirty'), null)
  await h.unmount()
})

test('Coder Settings opens as a tab, not a modal, and closes like a file', async () => {
  const contents = { 'src/a.ts': 'const a = 1\n' }
  const h = harness('ed-settings-tab', contents)
  await h.render({ path: 'src/a.ts', nonce: 1 })
  const editor = instances.at(-1)
  const store = tabsOf(h.root)

  // The chat header gear writes the pseudo-path into the same tab store.
  await act(async () => {
    store.set(current => ({ paths: [...current.paths, SETTINGS_TAB], active: SETTINGS_TAB }))
  })
  await h.flush()

  assert.ok(h.container.querySelector('.dc-set-dialog'), 'the settings surface fills the editor column')
  assert.equal(editor.getModel(), null, 'the file model is detached while settings is shown')
  assert.deepEqual(h.tabNames().map(node => node.textContent.trim()), ['a.ts', '设置'], 'the strip lists settings beside the files')

  // Going back to the file restores its buffer and hides the surface.
  await h.click(h.tabNames()[0])
  assert.equal(editor.getModel()?.getValue(), contents['src/a.ts'], 'the file buffer comes back')
  assert.equal(h.container.querySelector('.dc-set-dialog'), null)

  // The close button on the tab drops the surface, like closing a file.
  await h.click(h.tabNames()[1])
  const close = h.tabCloses().find(node => node.getAttribute('aria-label') === '关闭 设置')
  await h.click(close)
  assert.equal(h.container.querySelector('.dc-set-dialog'), null)
  assert.deepEqual(tabsOf(h.root).getSnapshot().paths, ['src/a.ts'], 'the settings tab is gone')
  await h.unmount()
})
