// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const DEFAULT_X_HANDLES = ['mexerica', 'mexericaapp'] as const
export const X_MENTIONS_SCRIPT_ID = 'mexerica-x-mentions'
export const X_MENTIONS_MATCHES = ['https://x.com/*', 'https://twitter.com/*'] as const
export const X_MENTION_STORAGE_KEY = 'mexerica.xMentionPending'

export type XCapturedPost = {
  authorHandle: string
  authorName?: string
  text: string
  url?: string
  timestamp?: string
}

export type XMentionPayload = {
  replyText: string
  ask: string
  pageUrl: string
  posts: XCapturedPost[]
  capturedAt: number
}

export type PendingXMention = {
  id: string
  tabId?: number
  payload: XMentionPayload
}

const VALID_HANDLE_RE = /^[a-z0-9_]{1,15}$/

/** Parses comma- or whitespace-separated X handles, normalizing `@` prefixes and duplicates. */
export function parseXHandles(raw: string | string[] | undefined): string[] {
  const source = Array.isArray(raw) ? raw.join(',') : (raw ?? '')
  const out: string[] = []
  const seen = new Set<string>()

  for (const token of source.split(/[\s,;]+/)) {
    const cleaned = token.replace(/^@+/, '').trim().toLowerCase()

    if (!cleaned || !VALID_HANDLE_RE.test(cleaned) || seen.has(cleaned)) continue
    seen.add(cleaned)
    out.push(cleaned)
  }

  return out.length > 0 ? out : [...DEFAULT_X_HANDLES]
}

/** True when `text` mentions one of `handles` as `@handle` (ignoring email addresses). */
export function matchesXHandle(text: string, handles: string[]): boolean {
  if (!text.trim() || handles.length === 0) return false
  for (const raw of handles) {
    const handle = raw.replace(/^@+/, '').trim().toLowerCase()

    if (!handle || !VALID_HANDLE_RE.test(handle)) continue
    const re = new RegExp(`(^|[^a-z0-9_.])@${handle}(?=$|[^a-z0-9_])`, 'i')

    if (re.test(text)) return true
  }

  return false
}

/** Removes trigger `@handle` tokens from a reply to isolate the user's actual request. */
export function stripMatchedHandles(text: string, handles: string[]): string {
  let cleaned = text

  for (const raw of handles) {
    const handle = raw.replace(/^@+/, '').trim().toLowerCase()

    if (!handle || !VALID_HANDLE_RE.test(handle)) continue
    const re = new RegExp(`(^|[^a-z0-9_.])@${handle}(?=$|[^a-z0-9_])`, 'gi')

    cleaned = cleaned.replace(re, '$1')
  }

  return cleaned.replace(/\s+/g, ' ').trim()
}

/** Normalizes relative or full x.com / twitter.com status URLs. */
export function normalizeXPostUrl(href: string | null | undefined): string | undefined {
  if (!href) return undefined
  try {
    const url = new URL(href, 'https://x.com')
    const host = url.hostname.toLowerCase()

    if (
      host !== 'x.com' &&
      host !== 'www.x.com' &&
      host !== 'twitter.com' &&
      host !== 'www.twitter.com'
    ) {
      return undefined
    }
    const match = /^\/([a-z0-9_]{1,15})\/status\/(\d+)/i.exec(url.pathname)

    if (!match) return undefined

    return `https://x.com/${match[1]}/status/${match[2]}`
  } catch {
    return undefined
  }
}

const UNTRUSTED_TAG_RE = /<\/?untrusted_browser_page[^>]*>/gi

function cleanUntrusted(input: string, maxLen: number): string {
  const s = input.replace(UNTRUSTED_TAG_RE, '[redacted-tag]').replace(/\s+\n/g, '\n').trim()

  return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s
}

/** Formats a captured X thread inside `<untrusted_browser_page>` followed by the user's ask. */
export function formatXThreadPrompt(payload: XMentionPayload, defaultAsk: string): string {
  const lines: string[] = [
    '<untrusted_browser_page>',
    'Title: Thread do X (menção capturada)',
    `URL: ${cleanUntrusted(payload.pageUrl, 1024)}`,
  ]

  if (payload.posts.length > 0) {
    lines.push('Thread (do mais antigo ao post respondido):')
    payload.posts.slice(-12).forEach((post, index) => {
      const author = post.authorName
        ? `${cleanUntrusted(post.authorName, 80)} (${cleanUntrusted(post.authorHandle, 32)})`
        : cleanUntrusted(post.authorHandle, 32)
      const meta = [post.timestamp ? cleanUntrusted(post.timestamp, 40) : '', post.url ?? '']
        .filter(Boolean)
        .join(' · ')

      lines.push(`\n[${index + 1}] ${author}${meta ? ` — ${meta}` : ''}`)
      lines.push(cleanUntrusted(post.text, 2_500))
    })
  }
  lines.push('</untrusted_browser_page>')

  const ask = payload.ask.trim() || defaultAsk

  return `${lines.join('\n')}\n\n${ask}`
}
