/**
 * Catalog + install checks.
 *
 * The Host reads the official MCP registry and ClawHub. These checks stub
 * `fetch` with the real response shapes and verify the normalization, the
 * installed flags, and that an install only writes `.dsh-coder/`.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-market', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/host/market.ts',
    '--outDir', '.test-build-market',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const market = await import(new URL('../.test-build-market/market.js', import.meta.url).href)
const config = await import(new URL('../.test-build-market/coderConfig.js', import.meta.url).href)
const skills = await import(new URL('../.test-build-market/skills.js', import.meta.url).href)

const SERVER = {
  name: 'com.example/tool',
  title: 'Example Tool',
  description: 'A tool for tests.',
  version: '1.2.3',
  websiteUrl: 'https://example.com',
  remotes: [{ type: 'streamable-http', url: 'https://example.com/mcp' }],
}

/** Install-with-env server used to prove the disabled default. */
const NPM_SERVER = {
  name: 'com.example/files',
  title: 'Files',
  description: 'Filesystem tools.',
  version: '0.1.0',
  packages: [{
    registryType: 'npm',
    identifier: 'example-files-mcp',
    runtimeHint: 'npx',
    runtimeArguments: [{ type: 'positional', value: '-y' }],
    environmentVariables: [{ name: 'ROOT', isRequired: true, description: 'Root folder.' }],
  }],
}

const SKILL_MD = '---\nname: React\ndescription: Builds React apps.\n---\n\n# React\n'

/** Fetch stub matching the registry and ClawHub shapes. */
async function stubFetch(input) {
  const url = String(input)
  const json = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
  if (url.includes('registry.modelcontextprotocol.io')) {
    if (url.includes('search=com.example%2Ffiles')) return json({ servers: [{ server: NPM_SERVER }], metadata: { count: 1 } })
    if (url.includes('search=')) return json({ servers: [], metadata: { count: 0 } })
    return json({ servers: [{ server: SERVER }], metadata: { count: 1, nextCursor: 'next-page' } })
  }
  if (url.includes('/api/v1/search')) {
    return json({
      results: [{
        displayName: 'React',
        install: { reference: 'ivangdavila/react' },
        downloads: 42,
        links: { canonical: '/ivangdavila/skills/react' },
      }],
    })
  }
  if (url.includes('/file?path=SKILL.md')) return { ok: true, status: 200, text: async () => SKILL_MD }
  if (url.includes('/api/v1/skills/react')) return json({ skill: { slug: 'react', latestVersion: { version: '1.0.7' } } })
  if (url.includes('/api/v1/skills?')) {
    return json({
      items: [{
        slug: 'react',
        displayName: 'React',
        summary: 'Builds React apps.',
        categories: ['dev'],
        tags: { latest: '1.0.7' },
        stats: { downloads: 99 },
      }],
    })
  }
  throw new Error(`unexpected URL ${url}`)
}

let workspace
const originalFetch = globalThis.fetch

before(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'dsh-coder-market-'))
  await mkdir(join(workspace, '.git'), { recursive: true })
  globalThis.fetch = stubFetch
})

after(async () => {
  globalThis.fetch = originalFetch
  await rm(workspace, { recursive: true, force: true })
  await rm(out, { recursive: true, force: true })
})

test('registry names become safe settings keys', () => {
  assert.equal(market.marketSlug('ac.compare/air-conditioners'), 'air-conditioners')
  assert.equal(market.marketSlug('io.github/user/space tool'), 'space-tool')
  assert.equal(market.marketSlug('///'), 'mcp-server')
})

test('the MCP catalog normalizes remotes and reports the next page', async () => {
  const page = await market.listMarket(workspace, 'mcp', '', undefined)
  assert.equal(page.entries.length, 1)
  const entry = page.entries[0]
  assert.equal(entry.id, 'com.example/tool')
  assert.equal(entry.name, 'Example Tool')
  assert.equal(entry.transport, 'http')
  assert.equal(entry.url, 'https://example.com/mcp')
  assert.equal(entry.installed, undefined)
  assert.equal(page.nextCursor, 'next-page')
})

test('installing an MCP server writes only the coder document', async () => {
  const installed = await market.installMcp(workspace, 'com.example/files')
  assert.equal(installed.name, 'files')
  assert.equal(installed.entry.transport, 'stdio')
  assert.equal(installed.entry.command, 'npx')
  assert.deepEqual([...(installed.entry.args ?? [])], ['-y', 'example-files-mcp'])
  assert.equal(installed.entry.enabled, false, 'a required env var keeps it stopped')

  const document = JSON.parse(await readFile(join(workspace, '.dsh-coder/settings.json'), 'utf8'))
  assert.equal(document.mcp.files.command, 'npx')
  assert.equal(document.mcp.files.env.ROOT, '')
  assert.equal(document.mcp['com.example/tool'], undefined, 'the registry name is not stored verbatim')

  const page = await market.listMarket(workspace, 'mcp', 'com.example/files', undefined)
  assert.equal(page.entries[0].installed, 'files', 'the catalog marks what is already installed')
})

test('the skill catalog lists trending entries and marks installed folders', async () => {
  const page = await market.listMarket(workspace, 'skill', '', undefined)
  assert.equal(page.entries[0].id, 'react')
  assert.equal(page.entries[0].downloads, 99)
  assert.deepEqual([...(page.entries[0].categories ?? [])], ['dev'], 'skills keep their catalog categories')
  assert.equal(page.entries[0].installed, undefined)

  const installed = await market.installSkill(workspace, 'react')
  assert.equal(installed.path, '.dsh-coder/skills/react/SKILL.md')
  const installedPage = await market.listMarket(workspace, 'skill', '', undefined)
  assert.equal(installedPage.entries[0].installed, true)
  const rows = await skills.listSkills(workspace, {})
  const react = rows.find(row => row.name === 'react')
  assert.equal(react?.title, 'React', 'the downloaded SKILL.md is a normal coder skill')
  await assert.rejects(() => market.installSkill(workspace, 'react'), /already exists|changed on disk/)
})

test('searching the skill catalog resolves the owner/reference form', async () => {
  const page = await market.listMarket(workspace, 'skill', 'react', undefined)
  assert.equal(page.entries[0].id, 'react')
  assert.equal(page.entries[0].author, undefined, 'search results carry no owner object')
  assert.equal(page.entries[0].downloads, 42)
})

test('the document stays valid after both installs', async () => {
  const read = await config.readCoderSettings(workspace)
  assert.deepEqual(read.warnings, [])
  assert.ok(Object.keys(read.settings.mcp).includes('files'))
})
