/**
 * Markdown preview renderer checks.
 *
 * The preview injects the rendered string with `dangerouslySetInnerHTML`, so
 * these cases pin the two things that matter: source HTML never becomes markup,
 * and the constructs a README uses actually render.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = fileURLToPath(new URL('../.test-build-markdown', import.meta.url))

rmSync(out, { recursive: true, force: true })
execFileSync(
  fileURLToPath(new URL('../node_modules/.bin/tsc', import.meta.url)),
  [
    'src/client/editor/markdown.ts',
    '--outDir', '.test-build-markdown',
    '--target', 'es2022',
    '--module', 'esnext',
    '--moduleResolution', 'bundler',
    '--skipLibCheck',
    '--strict',
    '--rewriteRelativeImportExtensions',
  ],
  { cwd: root, stdio: 'pipe' },
)

const { renderMarkdown } = await import(new URL('../.test-build-markdown/markdown.js', import.meta.url).href)

after(() => rmSync(out, { recursive: true, force: true }))

test('headings, emphasis, inline code and links render', () => {
  const html = renderMarkdown('# Title\n\nA **bold** and *soft* line with `code` and [a link](https://deepseek.com).\n')
  assert.match(html, /<h1>Title<\/h1>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /<em>soft<\/em>/)
  assert.match(html, /<code>code<\/code>/)
  assert.match(html, /<a href="https:\/\/deepseek\.com" target="_blank" rel="noreferrer">a link<\/a>/)
})

test('source HTML is escaped instead of becoming markup', () => {
  const html = renderMarkdown('<img src=x onerror="alert(1)">\n\n<script>alert(2)</script>\n')
  assert.equal(html.includes('<img'), false, 'a raw img tag never survives')
  assert.equal(html.includes('<script'), false, 'a raw script tag never survives')
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/)
})

test('unsafe link targets degrade to plain text', () => {
  const html = renderMarkdown('[click](javascript:alert)')
  assert.equal(html.includes('<a '), false, 'no anchor is emitted')
  assert.equal(html.includes('href'), false, 'the target never becomes an attribute')
  assert.match(html, /<p>click<\/p>/)
})

test('fenced code keeps its text and language', () => {
  const html = renderMarkdown('```ts\nconst a = 1 < 2\n```\n')
  assert.match(html, /<pre><code class="language-ts">const a = 1 &lt; 2<\/code><\/pre>/)
})

test('lists nest by indentation and switch type at the same level', () => {
  const html = renderMarkdown('- one\n  - nested\n- two\n\n1. first\n2. second\n')
  assert.match(html, /<ul><li>one<ul><li>nested<\/li><\/ul><\/li><li>two<\/li><\/ul>/)
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/)
})

test('blockquotes, rules and tables render', () => {
  const html = renderMarkdown('> quoted **text**\n\n---\n\n| name | value |\n| --- | --- |\n| a | 1 |\n')
  assert.match(html, /<blockquote><p>quoted <strong>text<\/strong><\/p><\/blockquote>/)
  assert.match(html, /<hr \/>/)
  assert.match(html, /<table><thead><tr><th>name<\/th><th>value<\/th><\/tr><\/thead><tbody><tr><td>a<\/td><td>1<\/td><\/tr><\/tbody><\/table>/)
})

test('empty and plain sources stay readable', () => {
  assert.equal(renderMarkdown(''), '')
  assert.equal(renderMarkdown('just text'), '<p>just text</p>')
})
