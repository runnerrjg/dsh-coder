/**
 * Chat header checks: the history list derivation, and the navigation the
 * header's three buttons drive.
 *
 * Two Host behaviours are asserted here because they are the whole reason the
 * buttons do not simply forward a call: `startSession`/`openSession` send the
 * layout back to the Conversation (so the panel has to be taken back), and
 * Settings has no programmatic entry (so its shortcut is replayed).
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-chat-header', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/chat/history.ts',
    'src/client/panel/chatNavigation.ts',
    '--outDir', '.test-build-chat-header',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const { historyEntries, relativeTime } = await import(
  new URL('../.test-build-chat-header/chat/history.js', import.meta.url).href
)

/** Epoch milliseconds of one ISO instant, the shape the Session list stores. */
const at = iso => Date.parse(iso)
const { createChatNavigation, openSettingsDialog } = await import(
  new URL('../.test-build-chat-header/panel/chatNavigation.js', import.meta.url).href
)

after(() => rmSync(out, { recursive: true, force: true }))

/** Minimal observable source, standing in for a Host store. */
function source(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    publish(next) {
      value = next
      for (const listener of [...listeners]) listener()
    },
    get size() { return listeners.size },
  }
}

test('history lists the main conversations, newest first', () => {
  const sessions = {
    ids: ['old', 'child', 'new', 'blank', 'undated'],
    byId: {
      old: { id: 'old', displayTitle: '旧会话', updatedAt: at('2026-11-20T10:00:00Z') },
      child: { id: 'child', displayTitle: '子代理', updatedAt: at('2026-11-29T10:00:00Z'), origin: 'subagent' },
      new: { id: 'new', displayTitle: '新会话标题', updatedAt: at('2026-11-28T10:00:00Z'), running: true },
      blank: {
        id: 'blank',
        blank: true,
        cwd: '/repo/dsh-coder',
        updatedAt: at('2026-11-27T10:00:00Z'),
      },
      undated: { id: 'undated', projectionValues: { workingDirectory: '/repo/other' } },
    },
  }
  const entries = historyEntries(sessions)
  assert.deepEqual(entries.map(entry => entry.id), ['new', 'blank', 'old', 'undated'], 'ordering is by last activity')
  assert.equal(entries[0].running, true, 'a running Session keeps its flag')
  assert.equal(entries[1].title, 'dsh-coder', 'a titleless row falls back to its folder')
  assert.equal(entries[1].blank, true)
  assert.equal(entries[3].title, 'other', 'the projection folder names the row too')
  assert.equal(entries.some(entry => entry.id === 'child'), false, 'subagent children are not history')
})

test('history titles fall back to the Session id, and the list is capped', () => {
  const many = { ids: [], byId: {} }
  for (let index = 0; index < 40; index += 1) {
    const id = `s${index}`
    many.ids.push(id)
    many.byId[id] = { id, updatedAt: Date.UTC(2026, 0, 1, 0, index) }
  }
  const entries = historyEntries(many)
  assert.equal(entries.length, 24, 'the menu shows at most 24 rows')
  assert.equal(entries[0].id, 's39', 'newest first')
  assert.equal(entries[0].title, 's39', 'no title, no folder: the id is the caption')
  assert.equal(historyEntries({ ids: ['missing'], byId: {} }).length, 0, 'a row without a summary is skipped')
})

test('relative time reads in the workbench voice', () => {
  const now = Date.parse('2026-11-29T12:00:00Z')
  assert.equal(relativeTime(undefined, now), '')
  assert.equal(relativeTime(Number.NaN, now), '')
  assert.equal(relativeTime(at('2026-11-29T11:59:40Z'), now), '刚刚')
  assert.equal(relativeTime(at('2026-11-29T12:00:30Z'), now), '刚刚', 'a Host clock ahead of ours is not a date')
  assert.equal(relativeTime(at('2026-11-29T11:40:00Z'), now), '20 分钟前')
  assert.equal(relativeTime(at('2026-11-29T09:00:00Z'), now), '3 小时前')
  assert.equal(relativeTime(at('2026-11-26T12:00:00Z'), now), '3 天前')
  assert.equal(relativeTime(at('2026-10-02T12:00:00Z'), now), '2026-10-02')
})

test('starting a Session takes the panel back from the Conversation', () => {
  const started = []
  const list = source({ ids: ['a'], byId: { a: { id: 'a', retainedBy: { mainView: 1 } } } })
  const panel = source({ activePanelId: 'dsh-coder' })
  const selected = []
  const navigation = createChatNavigation({
    panelId: 'dsh-coder',
    sessions: { list },
    layout: {
      selectPanel(id) {
        selected.push(id)
        panel.publish({ activePanelId: id })
      },
      panelInfo: panel,
    },
    workspace: () => ({
      startSession: () => { started.push(true) },
      openSession: id => { started.push(id) },
    }),
  })

  navigation.startSession()
  assert.deepEqual(started, [true], 'the Host owns creation')

  // What the Host does: commit the new main Session, then reveal the Conversation.
  list.publish({ ids: ['a', 'b'], byId: { a: { id: 'a' }, b: { id: 'b', retainedBy: { mainView: 1 } } } })
  panel.publish({ activePanelId: null })
  assert.deepEqual(selected, ['dsh-coder'], 'the workbench comes back')

  // Once restored, the watch is done: a later exit stays an exit.
  panel.publish({ activePanelId: null })
  assert.deepEqual(selected, ['dsh-coder'])

  navigation.openSession('a')
  assert.deepEqual(started, [true, 'a'])
  // Settle the second watch so its deadline timer does not outlive the test.
  panel.publish({ activePanelId: 'dsh-coder' })
})

test('a navigation that never lands leaves no listener behind', () => {
  const list = source({ ids: ['a'], byId: { a: { id: 'a', retainedBy: { mainView: 1 } } } })
  const panel = source({ activePanelId: 'dsh-coder' })
  const navigation = createChatNavigation({
    panelId: 'dsh-coder',
    sessions: { list },
    layout: { selectPanel() {}, panelInfo: panel },
    workspace: () => ({ startSession() {}, openSession() {} }),
  })
  navigation.startSession()
  assert.equal(list.size, 1, 'the watch is armed')
  // No Host reaction: the panel stays selected, so the watch stops on the next
  // tick and the Session store loses its listener.
  panel.publish({ activePanelId: 'dsh-coder' })
  assert.equal(list.size, 0)
  assert.equal(panel.size, 0)
})

test('a composition without a Workspace UI or panel source is inert', () => {
  const list = source({ ids: [], byId: {} })
  const navigation = createChatNavigation({
    panelId: 'dsh-coder',
    sessions: { list },
    layout: { selectPanel() { throw new Error('should not be called') } },
    workspace: () => undefined,
  })
  assert.doesNotThrow(() => navigation.startSession())
  assert.doesNotThrow(() => navigation.openSession('a'))
  assert.equal(list.size, 0)
})

test('settings is opened by replaying the shipped shortcut', () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>')
  const previous = globalThis.KeyboardEvent
  globalThis.KeyboardEvent = dom.window.KeyboardEvent
  const seen = []
  dom.window.document.addEventListener('keydown', (event) => {
    seen.push({ key: event.key, code: event.code, meta: event.metaKey, ctrl: event.ctrlKey, alt: event.altKey })
  })
  try {
    openSettingsDialog(dom.window.document)
  } finally {
    globalThis.KeyboardEvent = previous
  }
  assert.equal(seen.length, 2, 'both builds are asked, one modifier set each')
  assert.equal(seen[0].code, 'Comma')
  assert.equal(seen[0].key, ',')
  assert.equal(seen[0].alt, true, 'the web build binds Alt')
  assert.equal(seen[1].alt, false, 'the desktop build does not')
  assert.equal(seen[0].meta || seen[0].ctrl, true, 'primary is a platform modifier')
  assert.equal(seen[0].meta && seen[0].ctrl, false)
})
