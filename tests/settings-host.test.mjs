/**
 * Coder Settings host checks.
 *
 * The dialog may only touch `<workspace>/.dsh-coder/`: the document there is
 * versioned and validated, skills are plain SKILL.md folders, and the rule
 * whitelist refuses the Agent instruction chain. These checks drive the real
 * modules against a temporary workspace.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-settings-host', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/host/coderConfig.ts',
    'src/host/rules.ts',
    'src/host/skills.ts',
    'src/host/mcpProbe.ts',
    '--outDir', '.test-build-settings-host',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const configModule = await import(new URL('../.test-build-settings-host/coderConfig.js', import.meta.url).href)
const rulesModule = await import(new URL('../.test-build-settings-host/rules.js', import.meta.url).href)
const skillsModule = await import(new URL('../.test-build-settings-host/skills.js', import.meta.url).href)
const probeModule = await import(new URL('../.test-build-settings-host/mcpProbe.js', import.meta.url).href)

let workspace
let home

before(async () => {
  const base = await mkdtemp(join(tmpdir(), 'dsh-coder-settings-'))
  workspace = join(base, 'workspace')
  home = join(base, 'home')
  await mkdir(workspace, { recursive: true })
  await mkdir(home, { recursive: true })
  // A Git marker makes the workspace its own project root instead of walking
  // up into the machine's home directory.
  await mkdir(join(workspace, '.git'), { recursive: true })
  process.env.DSH_HOME = join(home, '.dsh')
  process.env.DSH_AGENTS_HOME = join(home, '.agents')
})

after(async () => {
  delete process.env.DSH_HOME
  delete process.env.DSH_AGENTS_HOME
  await rm(workspace, { recursive: true, force: true })
  await rm(home, { recursive: true, force: true })
  await rm(out, { recursive: true, force: true })
})

test('an absent document reads as defaults without a version', async () => {
  const read = await configModule.readCoderSettings(workspace)
  assert.deepEqual(read.settings, configModule.DEFAULT_CODER_SETTINGS)
  assert.equal(read.version, null)
  assert.deepEqual(read.warnings, [])
})

test('a saved document validates, version-checks and round-trips', async () => {
  const saved = await configModule.writeCoderSettings(workspace, {
    version: 1,
    mcp: {
      filesystem: { transport: 'stdio', command: 'npx', args: ['-y', 'server-fs'], enabled: true },
      remote: { transport: 'http', url: 'https://example.com/mcp', headers: { Authorization: 'Bearer x' }, enabled: false },
    },
    skills: { enabled: { review: false } },
  }, undefined)
  assert.equal(typeof saved.version, 'string')
  assert.equal(saved.settings.mcp.filesystem.command, 'npx')
  assert.equal(saved.settings.mcp.remote.enabled, false)

  const read = await configModule.readCoderSettings(workspace)
  assert.equal(read.version, saved.version)
  assert.equal(read.settings.skills.enabled.review, false)

  await assert.rejects(
    () => configModule.writeCoderSettings(workspace, read.settings, 'stale-version'),
    /changed on disk|already exists/,
    'a stale version must conflict instead of overwriting',
  )
})

test('invalid entries are refused with a readable message', async () => {
  assert.throws(
    () => configModule.validateSettings({ version: 1, mcp: { bad: { transport: 'carrier-pigeon', enabled: true } }, skills: { enabled: {} } }),
    /transport/,
  )
  assert.throws(
    () => configModule.validateSettings({ version: 1, mcp: { fs: { transport: 'stdio', enabled: true } }, skills: { enabled: {} } }),
    /command/,
  )
  assert.throws(
    () => configModule.validateSettings({ version: 1, mcp: { web: { transport: 'http', url: 'ftp://x', enabled: true } }, skills: { enabled: {} } }),
    /http/,
  )
  assert.throws(() => configModule.validateServer('../escape', { transport: 'stdio', command: 'x', enabled: true }), /不合法/)
  assert.deepEqual(configModule.validateSettings({}).mcp, {}, 'missing maps default to empty')
})

test('a malformed document is reported, not thrown', async () => {
  await mkdir(join(workspace, '.dsh-coder'), { recursive: true })
  await writeFile(join(workspace, '.dsh-coder/settings.json'), '{ not json', 'utf8')
  const read = await configModule.readCoderSettings(workspace)
  assert.deepEqual(read.settings, configModule.DEFAULT_CODER_SETTINGS)
  assert.equal(read.warnings.length, 1, 'the dialog needs to explain the fallback')
  await writeFile(join(workspace, '.dsh-coder/settings.json'), '{"version":1,"mcp":{},"skills":{"enabled":{}}}\n', 'utf8')
})

test('rules merge the instruction chain with the two writable folders', async () => {
  await writeFile(join(workspace, 'AGENTS.md'), '# Project\n', 'utf8')
  await writeFile(join(workspace, 'AGENTS.local.md'), '# Local\n', 'utf8')
  await mkdir(join(home, '.dsh'), { recursive: true })
  await writeFile(join(home, '.dsh/AGENTS.md'), '# User\n', 'utf8')
  await mkdir(join(workspace, '.dsh/rules'), { recursive: true })
  await writeFile(join(workspace, '.dsh/rules/api.md'), '# API\n', 'utf8')
  await mkdir(join(workspace, '.dsh-coder/rules'), { recursive: true })
  await writeFile(join(workspace, '.dsh-coder/rules/ui.md'), '# UI\n', 'utf8')

  const rows = await rulesModule.listRules(workspace)
  const byScope = scope => rows.filter(row => row.scope === scope)
  assert.equal(byScope('user-global').length, 1, 'the user-global AGENTS.md is listed first')
  assert.equal(rows[0].scope, 'user-global', 'user rules lead the list')
  assert.equal(byScope('project').length, 1)
  assert.equal(byScope('local').length, 1)
  assert.equal(byScope('dsh-rules').length, 1)
  assert.equal(byScope('coder-rules').length, 1)
  assert.equal(byScope('project')[0].writable, false, 'the instruction chain stays read-only')
  assert.equal(byScope('dsh-rules')[0].writable, true)
  assert.equal(byScope('coder-rules')[0].text, '# UI\n')
  assert.equal(typeof byScope('dsh-rules')[0].version, 'string', 'writable rows carry their version')
})

test('only the rule folders accept writes', async () => {
  await assert.rejects(
    () => rulesModule.writeRule(workspace, 'AGENTS.md', '# hacked\n', undefined),
    /只能在编辑器中查看/,
  )
  const listed = (await rulesModule.listRules(workspace)).find(row => row.path === '.dsh/rules/api.md')
  assert.ok(listed?.version, 'the list carries the version the editor saves against')
  const saved = await rulesModule.writeRule(workspace, '.dsh/rules/api.md', '# API 2\n', listed.version)
  assert.equal(typeof saved.version, 'string')
  await assert.rejects(
    () => rulesModule.writeRule(workspace, '.dsh/rules/api.md', '# API 3\n', listed.version),
    /changed on disk/,
  )

  const created = await rulesModule.createRule(workspace, 'Release Checklist', '# Release\n')
  assert.equal(created.path, '.dsh-coder/rules/release-checklist.md')
  await assert.rejects(() => rulesModule.createRule(workspace, 'Release Checklist', '# again\n'), /已存在/)

  const rows = await rulesModule.listRules(workspace)
  assert.ok(rows.some(row => row.path === '.dsh-coder/rules/release-checklist.md'))
  await rulesModule.removeRule(workspace, '.dsh-coder/rules/release-checklist.md')
  await assert.rejects(() => rulesModule.removeRule(workspace, 'AGENTS.md'), /只能在编辑器中查看/)
})

test('skills parse frontmatter and round-trip through SKILL.md', async () => {
  const text = '---\nname: Review\n description: bogus\ndescription: 审阅改动\nwhenToUse: 提交前\n---\n\n# Review\n\n步骤一。\n'
  const saved = await skillsModule.writeSkill(workspace, 'review', text, undefined)
  assert.equal(saved.path, '.dsh-coder/skills/review/SKILL.md')

  const rows = await skillsModule.listSkills(workspace, { review: false })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'Review')
  assert.equal(rows[0].description, '审阅改动')
  assert.equal(rows[0].whenToUse, '提交前')
  assert.equal(rows[0].enabled, false, 'the settings map decides the enabled flag')

  const document = await skillsModule.readSkill(workspace, 'review')
  assert.equal(document.version, saved.version)
  await assert.rejects(() => skillsModule.writeSkill(workspace, 'review', text, 'stale'), /changed on disk/)

  await skillsModule.removeSkill(workspace, 'review')
  assert.deepEqual(await skillsModule.listSkills(workspace, {}), [])
})

test('an unknown stdio command fails the probe instead of throwing', async () => {
  const result = await probeModule.probeServer(workspace, {
    transport: 'stdio',
    command: 'dsh-coder-command-that-does-not-exist',
    enabled: true,
    startupTimeoutMs: 2000,
  })
  assert.equal(result.ok, false)
  assert.equal(result.stage, 'initialize')
  assert.ok(result.message.length > 0)
})
