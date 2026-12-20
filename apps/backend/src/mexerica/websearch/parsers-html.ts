export type RawSearchItem = {
  title: string
  url: string
  snippet: string
  date?: string
  author?: string
  likes?: number
  comments?: number
}

export type ParseResult =
  | { ok: true; items: RawSearchItem[] }
  | { ok: false; reason: 'challenge_blocked' | 'invalid_payload' | 'upstream_error'; items: [] }

const DDG_CHALLENGE_PATTERNS = [
  /anomaly\.js/i,
  /bots use duckduckgo/i,
  /id=["']challenge-form["']/i,
  /if this error persists/i,
]

const STRIP_SELECTOR =
  'script, style, noscript, iframe, svg, template, head, form, [hidden], [aria-hidden="true"]'
const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'li',
  'tr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
])

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

export function decodeHtmlEntities(input: string): string {
  return input.replaceAll(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = Number.parseInt(code.slice(2), 16)

      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
    }
    if (code.startsWith('#')) {
      const cp = Number.parseInt(code.slice(1), 10)

      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
    }

    return Object.hasOwn(NAMED_ENTITIES, code) ? (NAMED_ENTITIES[code] ?? match) : match
  })
}

export function collapseSpaces(value: string): string {
  return decodeHtmlEntities(value).replaceAll(/\s+/g, ' ').trim()
}

function normalizeRawHref(trimmed: string): string {
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  if (trimmed.startsWith('/')) return `https://html.duckduckgo.com${trimmed}`

  return trimmed
}

function resolveDuckDuckGoHref(rawHref: string): string | null {
  const trimmed = decodeHtmlEntities(rawHref).trim()

  if (!trimmed) return null
  let parsed: URL

  try {
    parsed = new URL(normalizeRawHref(trimmed))
  } catch {
    return null
  }

  const host = parsed.hostname.toLowerCase()

  if (host === 'duckduckgo.com' || host.endsWith('.duckduckgo.com')) {
    const target = parsed.searchParams.get('uddg')

    if (!target) return null
    try {
      const targetUrl = new URL(target)

      if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') return null
      const targetHost = targetUrl.hostname.toLowerCase()

      if (targetHost === 'duckduckgo.com' || targetHost.endsWith('.duckduckgo.com')) return null

      return targetUrl.toString()
    } catch {
      return null
    }
  }

  return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null
}

/** Parses DuckDuckGo HTML search results cleanly and flags anti-bot challenge pages without bypassing them. */
export function parseDuckDuckGoHtml(html: string): ParseResult {
  if (DDG_CHALLENGE_PATTERNS.some((pattern) => pattern.test(html))) {
    return { ok: false, reason: 'challenge_blocked', items: [] }
  }

  const state: {
    entries: { title: string; href: string; snippet: string }[]
    current: { title: string; href: string; snippet: string } | null
    inTitle: boolean
    inSnippet: boolean
  } = { entries: [], current: null, inTitle: false, inSnippet: false }

  new HTMLRewriter()
    .on('.result', {
      element(el) {
        const entry = { title: '', href: '', snippet: '' }

        state.current = entry
        el.onEndTag(() => {
          state.entries.push(entry)
          if (state.current === entry) state.current = null
        })
      },
    })
    .on('a.result__a', {
      element(el) {
        state.current ??= { title: '', href: '', snippet: '' }
        state.current.href = el.getAttribute('href') ?? ''
        state.inTitle = true
        el.onEndTag(() => {
          state.inTitle = false
        })
      },
      text(chunk) {
        if (state.current && state.inTitle) state.current.title += chunk.text
      },
    })
    .on('.result__snippet', {
      element(el) {
        if (!state.current) return
        state.inSnippet = true
        el.onEndTag(() => {
          state.inSnippet = false
        })
      },
      text(chunk) {
        if (state.current && state.inSnippet) state.current.snippet += chunk.text
      },
    })
    .transform(html)

  if (state.current && !state.entries.includes(state.current)) {
    state.entries.push(state.current)
  }

  const items: RawSearchItem[] = []

  for (const entry of state.entries) {
    const url = resolveDuckDuckGoHref(entry.href)
    const title = collapseSpaces(entry.title)

    if (!url || !title) continue
    items.push({ title, url, snippet: collapseSpaces(entry.snippet) })
  }

  return { ok: true, items }
}

function isHiddenStyle(style: string): boolean {
  return /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(style)
}

/** Extracts title and visible text from HTML (or passes through plain text/markdown). */
export function parseDirectHtml(
  rawBody: string,
  contentType: string,
): { title: string; text: string } {
  const lowerType = contentType.toLowerCase()

  if (lowerType.includes('text/plain') || lowerType.includes('text/markdown')) {
    return { title: '', text: rawBody.trim() }
  }

  let title = ''

  new HTMLRewriter()
    .on('title', {
      text(chunk) {
        title += chunk.text
      },
    })
    .transform(rawBody)

  const visible = new HTMLRewriter()
    .on(STRIP_SELECTOR, {
      element(el) {
        el.remove()
      },
    })
    .on('[style]', {
      element(el) {
        if (isHiddenStyle(el.getAttribute('style') ?? '')) el.remove()
      },
    })
    .onDocument({
      comments(comment) {
        comment.remove()
      },
    })
    .transform(rawBody)

  const chunks: string[] = []

  new HTMLRewriter()
    .on('*', {
      element(el) {
        if (el.tagName === 'br') chunks.push('\n')
        if (BLOCK_TAGS.has(el.tagName)) {
          chunks.push('\n')
          el.onEndTag(() => {
            chunks.push('\n')
          })
        }
      },
    })
    .onDocument({
      text(chunk) {
        chunks.push(chunk.text)
      },
    })
    .transform(visible)

  const lines = decodeHtmlEntities(chunks.join(''))
    .split(/\r?\n/)
    .map((line) => line.replaceAll(/[ \t]+/g, ' ').trim())
    .filter(Boolean)

  return { title: collapseSpaces(title), text: lines.join('\n') }
}
