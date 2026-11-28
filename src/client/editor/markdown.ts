/**
 * Markdown renderer behind the editor preview.
 *
 * It is deliberately small and dependency-free, and it is an *escaping*
 * renderer: the preview injects its result as HTML, so every character of the
 * source goes through {@link escapeHtml} and only the tags emitted here reach
 * the DOM. Link targets are restricted to http(s), mailto and document-relative
 * forms, so a `javascript:` payload degrades to plain text.
 */

/** Escape text for both element content and quoted attribute values. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Target forms a preview link may use; anything else stays text. */
const SAFE_LINK = /^(?:https?:\/\/|mailto:|#|\/|\.{0,2}\/)/i

/**
 * Render the inline spans of one line: code, strong, emphasis and links.
 * @param source - raw source text, never pre-escaped.
 * @returns escaped HTML for the line content.
 */
export function renderInline(source: string): string {
  let out = ''
  let rest = source
  while (rest !== '') {
    const code = /^`([^`]+)`/.exec(rest)
    if (code !== null) {
      out += `<code>${escapeHtml(code[1] as string)}</code>`
      rest = rest.slice(code[0].length)
      continue
    }
    const strong = /^\*\*([\s\S]+?)\*\*/.exec(rest) ?? /^__([\s\S]+?)__/.exec(rest)
    if (strong !== null) {
      out += `<strong>${renderInline(strong[1] as string)}</strong>`
      rest = rest.slice(strong[0].length)
      continue
    }
    const emphasis = /^\*([^*\n]+?)\*/.exec(rest) ?? /^_([^_\n]+?)_/.exec(rest)
    if (emphasis !== null) {
      out += `<em>${renderInline(emphasis[1] as string)}</em>`
      rest = rest.slice(emphasis[0].length)
      continue
    }
    const link = /^\[([^\]]*)\]\(([^()\s]*)\)/.exec(rest)
    if (link !== null) {
      const href = (link[2] as string).trim()
      const label = renderInline(link[1] as string)
      out += SAFE_LINK.test(href)
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${label}</a>`
        : label
      rest = rest.slice(link[0].length)
      continue
    }
    // One character at a time: escaping the remainder would re-escape the
    // entities the branches above already produced.
    out += escapeHtml(rest[0] as string)
    rest = rest.slice(1)
  }
  return out
}

/** Opening line of a fenced code block. */
const FENCE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/
/** ATX heading. */
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
/** Horizontal rule. */
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
/** Bullet list item, capturing indentation and text. */
const BULLET = /^(\s*)[-*+]\s+(.*)$/
/** Ordered list item, capturing indentation and text. */
const ORDERED = /^(\s*)\d+[.)]\s+(.*)$/
/** Blockquote line. */
const QUOTE = /^\s{0,3}>\s?(.*)$/
/** Divider row of a GitHub-style table. */
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/

/** One collected list item, before list nesting is resolved. */
interface ListItem {
  readonly indent: number
  readonly ordered: boolean
  readonly text: string
}

/**
 * Split one table row into trimmed cells.
 * @param line - source line with or without outer pipes.
 * @returns the cells, without their surrounding pipes.
 */
function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim())
}

/**
 * Render a run of list items, nesting by indentation.
 * @param items - collected items, first item's indent is the base level.
 * @param baseIndent - indentation of the list being opened.
 * @returns the list HTML and how many items were consumed.
 */
function renderList(items: readonly ListItem[], baseIndent: number): { html: string, next: number } {
  const first = items[0] as ListItem
  const tag = first.ordered ? 'ol' : 'ul'
  let html = `<${tag}>`
  let index = 0
  while (index < items.length) {
    const item = items[index] as ListItem
    if (item.indent < baseIndent) break
    if (item.indent > baseIndent) {
      // An over-indented first item still opens a nested list on its own.
      const nested = renderList(items.slice(index), item.indent)
      html += nested.html
      index += nested.next
      continue
    }
    if (item.ordered !== first.ordered) break
    html += `<li>${renderInline(item.text)}`
    index += 1
    const child = items[index]
    if (child !== undefined && child.indent > baseIndent) {
      const nested = renderList(items.slice(index), child.indent)
      html += nested.html
      index += nested.next
    }
    html += '</li>'
  }
  return { html: `${html}</${tag}>`, next: index }
}

/** Whether one line opens a block other than a paragraph. */
function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line)
    || BULLET.test(line) || ORDERED.test(line)
}

/**
 * Render a Markdown document to HTML.
 * @param source - Markdown source, typically a file's current buffer.
 * @returns the safe HTML to inject into the preview.
 */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index] as string
    if (line.trim() === '') {
      index += 1
      continue
    }

    const fence = FENCE.exec(line)
    if (fence !== null) {
      const marker = fence[1] as string
      const language = fence[2] ?? ''
      const body: string[] = []
      index += 1
      while (index < lines.length && !(lines[index] as string).trim().startsWith(marker)) {
        body.push(lines[index] as string)
        index += 1
      }
      index += 1 // the closing fence
      const className = language === '' ? '' : ` class="language-${escapeHtml(language)}"`
      out.push(`<pre><code${className}>${escapeHtml(body.join('\n'))}</code></pre>`)
      continue
    }

    const heading = HEADING.exec(line)
    if (heading !== null) {
      const level = (heading[1] as string).length
      out.push(`<h${level}>${renderInline(heading[2] as string)}</h${level}>`)
      index += 1
      continue
    }

    if (RULE.test(line)) {
      out.push('<hr />')
      index += 1
      continue
    }

    if (QUOTE.test(line)) {
      const body: string[] = []
      while (index < lines.length) {
        const quoted = QUOTE.exec(lines[index] as string)
        if (quoted === null) break
        body.push(quoted[1] as string)
        index += 1
      }
      out.push(`<blockquote>${renderMarkdown(body.join('\n'))}</blockquote>`)
      continue
    }

    if (BULLET.test(line) || ORDERED.test(line)) {
      const items: ListItem[] = []
      let baseIndent = -1
      let baseOrdered = false
      while (index < lines.length) {
        const current = lines[index] as string
        const bullet = BULLET.exec(current)
        const ordered = bullet === null ? ORDERED.exec(current) : null
        const match = bullet ?? ordered
        if (match === null) break
        const indent = (match[1] as string).replace(/\t/g, '  ').length
        const isOrdered = ordered !== null
        if (items.length === 0) {
          baseIndent = indent
          baseOrdered = isOrdered
        } else if (indent <= baseIndent && isOrdered !== baseOrdered) {
          // A different marker at the same level starts a sibling list.
          break
        }
        items.push({ indent, ordered: isOrdered, text: match[2] as string })
        index += 1
      }
      out.push(renderList(items, baseIndent).html)
      continue
    }

    const divider = index + 1 < lines.length ? TABLE_DIVIDER.exec(lines[index + 1] as string) : null
    if (line.includes('|') && divider !== null) {
      const header = splitRow(line)
      const rows: string[][] = []
      index += 2
      while (index < lines.length && (lines[index] as string).includes('|') && (lines[index] as string).trim() !== '') {
        rows.push(splitRow(lines[index] as string))
        index += 1
      }
      const head = header.map(cell => `<th>${renderInline(cell)}</th>`).join('')
      const body = rows
        .map(row => `<tr>${row.map(cell => `<td>${renderInline(cell)}</td>`).join('')}</tr>`)
        .join('')
      out.push(`<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`)
      continue
    }

    const body: string[] = [line]
    index += 1
    while (index < lines.length) {
      const current = lines[index] as string
      if (current.trim() === '' || startsBlock(current)) break
      // A table directly under prose is a table, not paragraph text.
      if (current.includes('|') && index + 1 < lines.length && TABLE_DIVIDER.test(lines[index + 1] as string)) break
      body.push(current)
      index += 1
    }
    out.push(`<p>${renderInline(body.join('\n')).replace(/\n/g, '<br />')}</p>`)
  }
  return out.join('\n')
}
