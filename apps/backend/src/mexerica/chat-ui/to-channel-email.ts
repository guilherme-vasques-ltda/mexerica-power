import { escapeHtml } from '@/lib/email'

const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])
const SAFE_IMAGE_LINK_PROTOCOLS = new Set(['http:', 'https:'])
const CALLOUT_PREFIXES = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'])

function safeUrl(raw: string, allowed: ReadonlySet<string>): string | null {
  try {
    const parsed = new URL(raw.trim())

    return allowed.has(parsed.protocol) ? parsed.toString() : null
  } catch {
    return null
  }
}

/** Linear-time balanced-parenthesis URL reader starting at the `(` index. */
function readParenUrl(text: string, openParen: number): { url: string; end: number } | null {
  let depth = 0
  let i = openParen

  while (i < text.length) {
    const ch = text[i]

    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0) return { url: text.slice(openParen + 1, i), end: i + 1 }
    } else if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      return null
    }
    i += 1
  }

  return null
}

/** Linear-time Markdown link/image scanner: images become plain links, unsafe URIs become text. */
function replaceLinksAndImages(raw: string, stash: (html: string) => string): string {
  let out = ''
  let i = 0

  while (i < raw.length) {
    const isImage = raw[i] === '!' && raw[i + 1] === '['
    const bracketStart = isImage ? i + 1 : raw[i] === '[' ? i : -1

    if (bracketStart !== -1) {
      const bracketEnd = raw.indexOf(']', bracketStart + 1)

      if (bracketEnd !== -1 && raw[bracketEnd + 1] === '(') {
        const parsed = readParenUrl(raw, bracketEnd + 1)

        if (parsed && parsed.url.length > 0) {
          const label = raw.slice(bracketStart + 1, bracketEnd)
          const href = safeUrl(
            parsed.url,
            isImage ? SAFE_IMAGE_LINK_PROTOCOLS : SAFE_LINK_PROTOCOLS,
          )
          const visible = label.trim() || parsed.url.trim()

          out += href
            ? stash(
                `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(visible)}</a>`,
              )
            : visible
          i = parsed.end
          continue
        }
      }
    }
    out += raw[i] ?? ''
    i += 1
  }

  return out
}

/** Inline Markdown to safe HTML: images become plain links, scripts/tags stay escaped. */
function renderInline(raw: string): string {
  const tokens: string[] = []
  const stash = (html: string) => {
    const key = `@@MEXUITOK${String(tokens.length)}@@`

    tokens.push(html)

    return key
  }

  let text = replaceLinksAndImages(raw, stash)

  text = text.replace(/`([^`\n]+)`/g, (_m, code: string) =>
    stash(`<code>${escapeHtml(code)}</code>`),
  )

  let escaped = escapeHtml(text)

  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  escaped = escaped.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')

  return escaped.replace(/@@MEXUITOK(\d+)@@/g, (_m, idx: string) => tokens[Number(idx)] ?? '')
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')

  return trimmed.split('|').map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()

  if (!trimmed.includes('|') || !trimmed.includes('-')) return false
  const cells = splitTableRow(trimmed)

  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function renderTable(lines: string[]): string {
  const header = splitTableRow(lines[0] ?? '')
  const bodyRows = lines.slice(2).map(splitTableRow)
  const th = header.map((cell) => `<th>${renderInline(cell)}</th>`).join('')
  const trs = bodyRows
    .map((row) => {
      const tds = header.map((_, i) => `<td>${renderInline(row[i] ?? '')}</td>`).join('')

      return `<tr>${tds}</tr>`
    })
    .join('')

  return `<table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`
}

function parseHeading(trimmed: string): { level: number; text: string } | null {
  let level = 0

  while (level < 6 && trimmed[level] === '#') level += 1
  if (level === 0 || trimmed[level] !== ' ') return null
  const text = trimmed.slice(level + 1).trim()

  return text ? { level, text } : null
}

function parseCalloutMarker(content: string): { kind: string; title: string } | null {
  if (!content.startsWith('[!')) return null
  const close = content.indexOf(']')

  if (close === -1) return null
  const kind = content.slice(2, close).toUpperCase()

  if (!CALLOUT_PREFIXES.has(kind)) return null
  const rest = content.slice(close + 1)

  if (rest !== '' && !rest.startsWith(' ')) return null

  return { kind, title: rest.trim() }
}

function renderQuoteBlock(lines: string[], start: number): { html: string; next: number } {
  const quoteLines: string[] = []
  let i = start

  while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
    const content = (lines[i] ?? '').trim().slice(1).trimStart()
    const marker = parseCalloutMarker(content)

    if (marker) {
      const label = marker.title
        ? `${escapeHtml(marker.kind)}: ${renderInline(marker.title)}`
        : escapeHtml(marker.kind)

      quoteLines.push(`<strong>${label}</strong>`)
    } else if (content) {
      quoteLines.push(renderInline(content))
    }
    i += 1
  }

  return { html: `<blockquote><p>${quoteLines.join('<br>')}</p></blockquote>`, next: i }
}

function isBulletLine(trimmed: string): boolean {
  return (
    (trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed.startsWith('+ ')) &&
    trimmed.length > 2
  )
}

function renderListBlock(lines: string[], start: number): { html: string; next: number } {
  const items: string[] = []
  let i = start

  while (i < lines.length && isBulletLine((lines[i] ?? '').trim())) {
    items.push(`<li>${renderInline((lines[i] ?? '').trim().slice(2).trim())}</li>`)
    i += 1
  }

  return { html: `<ul>${items.join('')}</ul>`, next: i }
}

/**
 * Converts Markdown (including block fallbacks) into simple, script-free HTML
 * suitable for e-mail: escaped text, no `<script>`, images rendered as links.
 */
export function markdownToEmailHtml(markdown: string): string {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n')
  const out: string[] = []
  let i = 0

  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim()

    if (!trimmed) {
      i += 1
      continue
    }
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const tableLines = [lines[i] ?? '', lines[i + 1] ?? '']

      i += 2
      while (i < lines.length && (lines[i] ?? '').trim().includes('|')) {
        tableLines.push(lines[i] ?? '')
        i += 1
      }
      out.push(renderTable(tableLines))
      continue
    }
    const heading = parseHeading(trimmed)

    if (heading) {
      out.push(
        `<h${String(heading.level)}>${renderInline(heading.text)}</h${String(heading.level)}>`,
      )
      i += 1
      continue
    }
    if (trimmed.startsWith('>')) {
      const block = renderQuoteBlock(lines, i)

      out.push(block.html)
      i = block.next
      continue
    }
    if (isBulletLine(trimmed)) {
      const block = renderListBlock(lines, i)

      out.push(block.html)
      i = block.next
      continue
    }
    const para: string[] = []

    while (i < lines.length) {
      const cur = (lines[i] ?? '').trim()

      if (!cur || cur.startsWith('>') || isBulletLine(cur) || parseHeading(cur)) break
      para.push(renderInline(cur))
      i += 1
    }
    if (para.length > 0) out.push(`<p>${para.join('<br>')}</p>`)
  }

  return out.join('\n')
}
