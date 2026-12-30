// The research services a person may connect with their own key, and how each one is called.
import { z } from 'zod'

import { evaluateDomainPolicy } from '@/mexerica/websearch/domain-policy'
import { MAX_SNIPPET_CHARS } from '@/mexerica/websearch/sanitize'

import type { DomainPolicy } from '@/mexerica/websearch/domain-policy'

export const RESEARCH_SERVICES = ['exa', 'firecrawl'] as const
export type ResearchService = (typeof RESEARCH_SERVICES)[number]

export const RESEARCH_SERVICE_NAMES: Record<ResearchService, string> = {
  exa: 'Exa',
  firecrawl: 'Firecrawl',
}

export const researchService = (value: string): value is ResearchService =>
  RESEARCH_SERVICES.some((service) => service === value)

export type ResearchRequest = {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
}

export type ResearchSearch = { query: string; count: number; days?: number }
export type ResearchSource = { title: string; url: string; snippet: string; date?: string }
export type ResearchPage = {
  title: string
  url: string
  text: string
  date?: string
  pdfLimit?: number
}

/** Limit a long read before making excerpts. The HTTP response has a separate byte limit. */
export const MAX_RESEARCH_PAGE_CHARS = 48_000

type Adapter = {
  /** A call that proves the key and spends nothing. */
  check: (key: string) => ResearchRequest
  /** Whether that call's status says the key works; null when it says neither. */
  checked: (status: number) => boolean | null
  search: (key: string, input: ResearchSearch, now: Date) => ResearchRequest
  found: (body: unknown) => ResearchSource[] | null
  read: (key: string, url: string, fresh?: boolean) => ResearchRequest
  /** The page's text, or null when the service could not read it. */
  page: (body: unknown, url: string, requireOrigin?: boolean) => ResearchPage | null
}

const DAY_MS = 86_400_000
/** Firecrawl bills each PDF page, so a long PDF stops here. */
const PDF_PAGES = 10

const text = z.string().nullish()

const exaResult = z.object({
  title: text,
  url: z.string(),
  publishedDate: text,
  text,
  highlights: z.array(z.string()).nullish(),
})
const exaBody = z.object({ results: z.array(exaResult) })

const firecrawlSearch = z.object({
  success: z.literal(true),
  data: z.object({
    web: z.array(z.object({ title: text, url: z.string(), description: text })).nullish(),
  }),
})
const firecrawlPage = z.object({
  success: z.literal(true),
  data: z.object({
    markdown: text,
    metadata: z
      .object({
        title: z.unknown().optional(),
        url: text,
        sourceURL: text,
        statusCode: z.unknown().optional(),
        contentType: text,
      })
      .partial()
      .nullish(),
  }),
})

const post = (url: string, headers: Record<string, string>, body: object): ResearchRequest => ({
  url,
  method: 'POST',
  headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
})
const exa = (key: string, path: string, body: object) =>
  post(`https://api.exa.ai/${path}`, { 'x-api-key': key }, body)
const bearer = (key: string) => ({ Authorization: `Bearer ${key}` })
const firecrawl = (key: string, path: string, body: object) =>
  post(`https://api.firecrawl.dev/v2/${path}`, bearer(key), body)

const since = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS).toISOString()

/** The day of a page, left out when the service sent something that is not a real date. */
function dated(date?: string | null) {
  const day = date?.slice(0, 10) ?? ''
  const at = new Date(`${day}T00:00:00Z`)

  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day ? { date: day } : {}
}

export const RESEARCH_ADAPTERS: Record<ResearchService, Adapter> = {
  exa: {
    // An empty search is refused before it runs: 401 for a wrong key, 400 once the key signed in.
    check: (key) => exa(key, 'search', {}),
    checked: (status) => {
      if (status === 401) return false

      return status === 400 || status === 422 ? true : null
    },
    search: (key, { query, count, days }, now) =>
      exa(key, 'search', {
        query,
        type: 'auto',
        numResults: count,
        ...(days === undefined ? {} : { startPublishedDate: since(now, days) }),
        // One kind of content only: each kind is billed per page.
        contents: { highlights: { maxCharacters: MAX_SNIPPET_CHARS } },
      }),
    found: (body) =>
      exaBody.safeParse(body).data?.results.map((item) => ({
        title: item.title?.trim() || item.url,
        url: item.url,
        snippet: item.highlights?.join(' ') ?? '',
        ...dated(item.publishedDate),
      })) ?? null,
    read: (key, url, fresh) =>
      exa(key, 'contents', {
        urls: [url],
        text: { maxCharacters: MAX_RESEARCH_PAGE_CHARS },
        ...(fresh && { maxAgeHours: 0 }),
      }),
    page: (body, url) => {
      const item = exaBody.safeParse(body).data?.results[0]

      if (!item?.text) return null

      return {
        title: item.title?.trim() || url,
        url: item.url,
        text: item.text,
        ...dated(item.publishedDate),
      }
    },
  },
  firecrawl: {
    check: (key) => ({
      url: 'https://api.firecrawl.dev/v2/team/credit-usage',
      method: 'GET',
      headers: { Accept: 'application/json', ...bearer(key) },
    }),
    checked: (status) => {
      if (status === 401) return false

      return status >= 200 && status < 300 ? true : null
    },
    search: (key, { query, count, days }, now) =>
      // Results only: asking for each page's content here would bill a read per result.
      firecrawl(key, 'search', {
        query,
        limit: count,
        sources: [{ type: 'web' }],
        ...(days === undefined ? {} : { date: { from: since(now, days).slice(0, 10) } }),
      }),
    found: (body) => {
      const parsed = firecrawlSearch.safeParse(body)

      if (!parsed.success) return null

      return (parsed.data.data.web ?? []).map((item) => ({
        title: item.title?.trim() || item.url,
        url: item.url,
        snippet: item.description ?? '',
      }))
    },
    read: (key, url, fresh) =>
      firecrawl(key, 'scrape', {
        url,
        formats: ['markdown'],
        onlyMainContent: true,
        parsers: [{ type: 'pdf', maxPages: PDF_PAGES }],
        storeInCache: false,
        ...(fresh && { maxAge: 0 }),
      }),
    page: (body, url, requireOrigin) => {
      const data = firecrawlPage.safeParse(body).data?.data

      const origin = data?.metadata?.url || data?.metadata?.sourceURL

      const status = data?.metadata?.statusCode
      const statusOk =
        status == null || (typeof status === 'number' && status >= 200 && status < 300)

      if (!data?.markdown || (requireOrigin && (!origin || !statusOk))) return null
      const title = data.metadata?.title

      const source = requireOrigin
        ? origin!
        : (data.metadata?.url ?? data.metadata?.sourceURL ?? url)
      const isPdf =
        data.metadata?.contentType?.toLowerCase().startsWith('application/pdf') ||
        [source, url].some((address) => /\.pdf(?:[?#]|$)/i.test(address))

      return {
        title: (typeof title === 'string' && title.trim()) || url,
        url: source,
        text: data.markdown,
        ...(isPdf && { pdfLimit: PDF_PAGES }),
      }
    },
  },
}

/** The address as a safe public one within the server's domain rules, or null. */
export function publicSource(url: string, policy: DomainPolicy) {
  const checked = evaluateDomainPolicy(url, policy)

  return checked.ok ? { url: checked.url.toString(), domain: checked.domain } : null
}
