// Keep only cleaned text, briefly, for the turn that obtained it.
import { randomUUID } from 'node:crypto'

import { BoundedTtlCache } from '@/lib/byos/gcp-monitoring-dashboards/cache'
import {
  MAX_PAGE_TEXT_CHARS,
  MAX_TITLE_CHARS,
  sanitizeWebText,
  WEB_OUTSIDE_WARNING,
} from '@/mexerica/websearch/sanitize'

import { MAX_RESEARCH_PAGE_CHARS, publicSource, RESEARCH_SERVICE_NAMES } from './services'

import type { ResearchAnswer, ResearchSourceView } from './run'
import type { ResearchPage, ResearchService } from './services'
import type { DomainPolicy } from '@/mexerica/websearch/domain-policy'

const PAGE_TTL_MS = 5 * 60_000
const MAX_RECENT_READS = 128

type Reading = {
  url: string
  service: string
  source: ResearchSourceView
  parts: string[]
  incomplete: boolean
  pdfLimit?: number
}

function wholeParts(text: string): string[] {
  if (text.length <= MAX_PAGE_TEXT_CHARS) return [text]
  const parts: string[] = []

  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + MAX_PAGE_TEXT_CHARS)
    // Do not divide a surrogate pair between results.
    const before = text.charCodeAt(end - 1)

    if (end < text.length && before >= 0xd800 && before <= 0xdbff) end--
    parts.push(text.slice(start, end))
    start = end
  }

  return parts
}

export function preparePage(
  service: ResearchService,
  page: ResearchPage,
  source: Pick<ResearchSourceView, 'url' | 'domain'>,
  url: string,
  key: string,
  streamTruncated: boolean,
): Reading {
  const hideKey = (text: string) => (key ? text.replaceAll(key, '[redacted]') : text)
  // Clean before slicing so a secret split between two excerpts is still redacted.
  const body = sanitizeWebText(hideKey(page.text), {
    maxChars: MAX_RESEARCH_PAGE_CHARS,
    multiline: true,
  })
  const title = sanitizeWebText(hideKey(page.title), { maxChars: MAX_TITLE_CHARS })

  return {
    url,
    service: RESEARCH_SERVICE_NAMES[service],
    source: { ...source, title: title.text, ...(page.date && { date: page.date }) },
    parts: wholeParts(body.text),
    pdfLimit: page.pdfLimit,
    incomplete:
      streamTruncated ||
      body.truncated ||
      (service === 'exa' && page.text.length >= MAX_RESEARCH_PAGE_CHARS),
  }
}

function excerpt(reading: Reading, id: string, index: number): ResearchAnswer {
  const more = index + 1 < reading.parts.length
  const next = more ? { url: reading.url, continuation: `${id}:${String(index + 1)}` } : undefined
  const partial = reading.incomplete
    ? ' The page may contain additional text beyond the part received. State that if it matters.'
    : ''

  const pdf = reading.pdfLimit
    ? ` The service reads at most ${String(reading.pdfLimit)} PDF pages in this request.`
    : ''

  const text = reading.parts[index]
  // Each result carries a single excerpt. A last part by itself does not prove the rest was read.
  let source = reading.source

  if (text?.trim()) {
    if (reading.incomplete || reading.parts.length > 1) source = { ...source, reading: 'partial' }
    // A PDF limit alone does not tell us whether the service stopped before its end.
    else if (!reading.pdfLimit) source = { ...source, reading: 'consulted' }
  }

  return {
    service: reading.service,
    sources: [source],
    text,
    truncated: more || reading.incomplete,
    ...(next && { next }),
    note: `${WEB_OUTSIDE_WARNING} Cite the page, with its link.${next ? ' Use next to read further from the same result.' : ''}${partial}${pdf}`,
  }
}

export function recentPages(now: () => number = Date.now) {
  const saved = new BoundedTtlCache<{ scope: string; reading: Reading }>(
    PAGE_TTL_MS,
    MAX_RECENT_READS,
    now,
  )

  return {
    first(scope: string, reading: Reading) {
      const id = reading.parts.length > 1 ? randomUUID() : ''

      if (id) saved.set(id, { scope, reading })

      return excerpt(reading, id, 0)
    },
    next(scope: string, continuation: string, policy: DomainPolicy) {
      const [id = '', part] = continuation.split(':')
      const entry = saved.get(id)
      const index = Number(part)

      if (!entry || entry.scope !== scope || !Number.isInteger(index) || index < 1) return null
      if (index >= entry.reading.parts.length || !publicSource(entry.reading.source.url, policy))
        return null

      return excerpt(entry.reading, id, index)
    },
  }
}

export type RecentPages = ReturnType<typeof recentPages>
