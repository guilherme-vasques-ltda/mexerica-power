// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const DEFAULT_X_HANDLES = ['mexericabot'] as const
export const DEFAULT_X_HANDLES_SETTING = DEFAULT_X_HANDLES.join(', ')
const LEGACY_DEFAULT_X_HANDLES = ['mexerica', 'mexericaapp']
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
  /** The account signed in when it was saved; only that one sends it. Missing before 1.0.5. */
  account?: string
  payload: XMentionPayload
}

const MAX_PENDING_X_MENTIONS = 20

/** Normalizes stored pending X mentions (supports legacy single-object storage and queue arrays). */
export function normalizePendingXMentions(raw: unknown): PendingXMention[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : []
  const out: PendingXMention[] = []
  const seen = new Set<string>()

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<PendingXMention>

    if (typeof rec.id !== 'string' || !rec.id || seen.has(rec.id)) continue
    if (!rec.payload || typeof rec.payload !== 'object') continue
    seen.add(rec.id)
    out.push({
      id: rec.id,
      ...(typeof rec.tabId === 'number' ? { tabId: rec.tabId } : {}),
      ...(typeof rec.account === 'string' ? { account: rec.account } : {}),
      payload: rec.payload,
    })
  }

  return out.slice(-MAX_PENDING_X_MENTIONS)
}

export async function readPendingXMentions(): Promise<PendingXMention[]> {
  const raw: Record<string, unknown> = await chrome.storage.local
    .get(X_MENTION_STORAGE_KEY)
    .catch(() => ({}))

  return normalizePendingXMentions(raw[X_MENTION_STORAGE_KEY])
}

export async function enqueuePendingXMention(item: PendingXMention): Promise<PendingXMention[]> {
  const current = await readPendingXMentions()
  const next = [...current.filter((m) => m.id !== item.id), item].slice(-MAX_PENDING_X_MENTIONS)

  await chrome.storage.local.set({ [X_MENTION_STORAGE_KEY]: next })

  return next
}

export async function removePendingXMention(id: string): Promise<PendingXMention[]> {
  const current = await readPendingXMentions()
  const next = current.filter((m) => m.id !== id)

  if (next.length === 0) {
    await chrome.storage.local.remove(X_MENTION_STORAGE_KEY).catch(() => {})
  } else {
    await chrome.storage.local.set({ [X_MENTION_STORAGE_KEY]: next }).catch(() => {})
  }

  return next
}

/** Deletes what is not of the account signed in now; without one, everything. */
export async function keepXMentionsOf(account: string | null): Promise<void> {
  const current = await readPendingXMentions()
  const own = account ? current.filter((mention) => mention.account === account) : []

  if (own.length === current.length) return
  if (own.length > 0) await chrome.storage.local.set({ [X_MENTION_STORAGE_KEY]: own })
  else await chrome.storage.local.remove(X_MENTION_STORAGE_KEY)
}

/** Validates untrusted payload arriving from the X content script before enqueueing. */
export function sanitizeXMentionPayload(raw: unknown): XMentionPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>

  if (typeof rec.replyText !== 'string' || !rec.replyText.trim()) return null
  if (typeof rec.pageUrl !== 'string') return null
  try {
    const u = new URL(rec.pageUrl)
    const h = u.hostname.toLowerCase()

    if (h !== 'x.com' && h !== 'www.x.com' && h !== 'twitter.com' && h !== 'www.twitter.com') {
      return null
    }
  } catch {
    return null
  }
  const rawPosts = Array.isArray(rec.posts) ? rec.posts : []
  const posts: XCapturedPost[] = []

  for (const p of rawPosts.slice(-12)) {
    if (!p || typeof p !== 'object') continue
    const pr = p as Record<string, unknown>
    const authorHandle =
      typeof pr.authorHandle === 'string' ? pr.authorHandle.slice(0, 32) : '@unknown'
    const text = typeof pr.text === 'string' ? pr.text.slice(0, 2_500) : ''

    if (!text) continue
    const url = typeof pr.url === 'string' ? normalizeXPostUrl(pr.url) : undefined

    posts.push({
      authorHandle,
      ...(typeof pr.authorName === 'string' && pr.authorName
        ? { authorName: pr.authorName.slice(0, 80) }
        : {}),
      text,
      ...(url ? { url } : {}),
      ...(typeof pr.timestamp === 'string' && pr.timestamp
        ? { timestamp: pr.timestamp.slice(0, 40) }
        : {}),
    })
  }

  return {
    replyText: rec.replyText.slice(0, 4_000),
    ask: typeof rec.ask === 'string' ? rec.ask.slice(0, 4_000) : '',
    pageUrl: rec.pageUrl.slice(0, 1_024),
    posts,
    capturedAt: typeof rec.capturedAt === 'number' ? rec.capturedAt : Date.now(),
  }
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

/** Moves the pre-1.0.1 default handles to the current default, keeping any customized list. */
export function migrateXHandlesSetting(value: string | undefined): string | undefined {
  if (!value) return value
  const handles = parseXHandles(value)
  const isLegacyDefault =
    handles.length === LEGACY_DEFAULT_X_HANDLES.length &&
    LEGACY_DEFAULT_X_HANDLES.every((handle) => handles.includes(handle))

  return isLegacyDefault ? DEFAULT_X_HANDLES_SETTING : value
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

export type XBotAckRequest = {
  teamId: string
  sessionId: string
  postUrl: string
  replyText: string
  locale: string
}

/** What the server needs to answer on X for a save: the post replied to and what the person typed. */
export function xBotAckRequest(
  payload: XMentionPayload,
  teamId: string,
  sessionId: string,
  locale: string,
): XBotAckRequest | null {
  const saved = payload.posts.at(-1)?.url

  if (!saved || !teamId || !sessionId) return null

  return { teamId, sessionId, postUrl: saved, replyText: payload.replyText, locale }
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
