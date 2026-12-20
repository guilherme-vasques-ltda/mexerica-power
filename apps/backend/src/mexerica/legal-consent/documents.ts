// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LEGAL_PRIVACY_VERSION, LEGAL_TERMS_VERSION } from './store'

import type { LegalDocId } from './store'

export type LegalDocumentSection = {
  heading?: string
  paragraphs: string[]
}

export type LegalDocumentPayload = {
  doc: LegalDocId
  version: string
  url: string
  title: string
  updatedLabel: string | null
  sections: LegalDocumentSection[]
  unavailable?: boolean
}

const SITE_ORIGIN = 'https://www.mexerica.app'
const CACHE_TTL_MS = 60 * 60 * 1000
const MAX_BYTES = 128 * 1024
const FETCH_TIMEOUT_MS = 8_000

type LangBucket = 'pt' | 'es' | 'en'

const DOC_PATHS: Record<LangBucket, Record<LegalDocId, string>> = {
  pt: { terms: '/termos/', privacy: '/privacidade/' },
  es: { terms: '/es/terms/', privacy: '/es/privacy/' },
  en: { terms: '/terms/', privacy: '/privacy/' },
}

const FALLBACK_TITLES: Record<LangBucket, Record<LegalDocId, string>> = {
  pt: { terms: 'Termos de Uso', privacy: 'Política de Privacidade' },
  es: { terms: 'Términos de Uso', privacy: 'Política de Privacidad' },
  en: { terms: 'Terms of Service', privacy: 'Privacy Policy' },
}

const UPDATED_RE = /^(última atualização|last updated|última actualización)\s*:/i
const cache = new Map<string, { expiresAt: number; payload: LegalDocumentPayload }>()

export function resolveLegalLang(raw: string | undefined): LangBucket {
  const lower = (raw ?? '').trim().toLowerCase()

  if (lower.startsWith('pt')) return 'pt'
  if (lower.startsWith('es')) return 'es'

  return 'en'
}

export function legalDocumentUrl(doc: LegalDocId, lang?: string): string {
  return `${SITE_ORIGIN}${DOC_PATHS[resolveLegalLang(lang)][doc]}`
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  middot: '·',
  mdash: '—',
  ndash: '–',
}

function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|nbsp|amp|lt|gt|quot|apos|middot|mdash|ndash);/gi,
    (source: string, raw: string) => {
      const name = raw.toLowerCase()

      if (!name.startsWith('#')) return NAMED_ENTITIES[name] ?? source
      const codePoint = name.startsWith('#x') ? parseInt(name.slice(2), 16) : Number(name.slice(1))

      return codePoint > 0 && codePoint <= 0x10ffff && (codePoint < 0xd800 || codePoint > 0xdfff)
        ? String.fromCodePoint(codePoint)
        : source
    },
  )
}

function stripTags(html: string): string {
  let out = ''
  let inTag = false

  for (const ch of html) {
    if (ch === '<') {
      inTag = true
      out += ' '
    } else if (ch === '>') {
      inTag = false
    } else if (!inTag) {
      out += ch
    }
  }

  return decodeEntities(out).split(/\s+/).filter(Boolean).join(' ')
}

function stripElement(html: string, tag: 'script' | 'style'): string {
  const lower = html.toLowerCase()
  const open = `<${tag}`
  const close = `</${tag}>`
  let out = ''
  let pos = 0

  while (pos < html.length) {
    const start = lower.indexOf(open, pos)

    if (start === -1) {
      out += html.slice(pos)
      break
    }
    out += html.slice(pos, start)
    const end = lower.indexOf(close, start)

    if (end === -1) break
    pos = end + close.length
  }

  return out
}

function extractMain(html: string): string {
  const lower = html.toLowerCase()
  const open = lower.indexOf('<main')
  const openEnd = open === -1 ? -1 : lower.indexOf('>', open)
  const close = openEnd === -1 ? -1 : lower.indexOf('</main>', openEnd)
  const inner = openEnd !== -1 && close !== -1 ? html.slice(openEnd + 1, close) : html

  return stripElement(stripElement(inner, 'script'), 'style')
}

function extractTagBlocks(html: string): { tag: string; text: string }[] {
  const blocks: { tag: string; text: string }[] = []
  const re = /<(h1|h2|h3|p|li)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi
  let match = re.exec(html)

  while (match) {
    const [, tag, inner] = match
    const text = tag && inner ? stripTags(inner) : ''

    if (tag && text) blocks.push({ tag: tag.toLowerCase(), text })
    match = re.exec(html)
  }

  return blocks
}

function isUpdatedMeta(
  updatedLabel: string | null,
  sectionsCount: number,
  currentHeading: string | undefined,
  text: string,
): boolean {
  return !updatedLabel && sectionsCount === 0 && !currentHeading && UPDATED_RE.test(text)
}

export function parseLegalHtml(
  html: string,
  doc: LegalDocId,
  bucket: LangBucket,
  url: string,
): LegalDocumentPayload {
  const version = doc === 'terms' ? LEGAL_TERMS_VERSION : LEGAL_PRIVACY_VERSION
  const blocks = extractTagBlocks(extractMain(html))
  let title = FALLBACK_TITLES[bucket][doc]
  let updatedLabel: string | null = null
  const sections: LegalDocumentSection[] = []
  let current: LegalDocumentSection = { paragraphs: [] }

  for (const { tag, text } of blocks) {
    if (tag === 'h1') {
      title = text
    } else if (tag === 'h2' || tag === 'h3') {
      if (current.heading || current.paragraphs.length > 0) sections.push(current)
      current = { heading: text, paragraphs: [] }
    } else if (isUpdatedMeta(updatedLabel, sections.length, current.heading, text)) {
      updatedLabel = text
    } else {
      current.paragraphs.push(tag === 'li' ? `• ${text}` : text)
    }
  }

  if (current.heading || current.paragraphs.length > 0) sections.push(current)

  return {
    doc,
    version,
    url,
    title,
    updatedLabel,
    sections,
    ...(sections.length === 0 ? { unavailable: true } : {}),
  }
}

async function fetchFixedOrigin(url: string, fetcher: typeof fetch): Promise<string | null> {
  let target = url
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)

  for (let hop = 0; hop < 2; hop++) {
    const res = await fetcher(target, {
      redirect: 'manual',
      signal,
      headers: { Accept: 'text/html' },
    })

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')

      await res.body?.cancel()
      if (!loc) return null
      const resolved = new URL(loc, target)

      if (resolved.origin !== SITE_ORIGIN) return null
      target = `${resolved.origin}${resolved.pathname}`
      continue
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel()

      return null
    }

    return readBoundedHtml(res.body)
  }

  return null
}

async function readBoundedHtml(body: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let html = ''

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) return html + decoder.decode()
      bytes += value.byteLength
      if (bytes > MAX_BYTES) {
        await reader.cancel()

        return null
      }
      html += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
}

export async function fetchLegalDocument(
  doc: LegalDocId,
  lang?: string,
  fetcher: typeof fetch = fetch,
): Promise<LegalDocumentPayload> {
  const bucket = resolveLegalLang(lang)
  const key = `${doc}:${bucket}`
  const now = Date.now()
  const hit = cache.get(key)

  if (hit && hit.expiresAt > now) return hit.payload

  const url = legalDocumentUrl(doc, bucket)
  const version = doc === 'terms' ? LEGAL_TERMS_VERSION : LEGAL_PRIVACY_VERSION

  try {
    const html = await fetchFixedOrigin(url, fetcher)

    if (html) {
      const payload = parseLegalHtml(html, doc, bucket, url)

      if (!payload.unavailable) {
        cache.set(key, { expiresAt: now + CACHE_TTL_MS, payload })
      }

      return payload
    }
  } catch {
    // Fall through to unavailable response without inventing legal text.
  }

  return {
    doc,
    version,
    url,
    title: FALLBACK_TITLES[bucket][doc],
    updatedLabel: null,
    sections: [],
    unavailable: true,
  }
}

export function clearLegalDocumentCache(): void {
  cache.clear()
}
