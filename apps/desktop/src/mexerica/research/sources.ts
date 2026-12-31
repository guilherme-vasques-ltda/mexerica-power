// The sources a research call brought back, read from its result to be shown under the answer.
export type ResearchSource = {
  title: string
  url: string
  domain: string
  date?: string
  readAt?: string
  validUntil?: string
  refreshFailed?: true
}
export type ResearchSources = { service: string; sources: ResearchSource[] }

/** Mexerica's own tools, under each prefix a runtime gives them; another server's never match. */
const TOOL = /^(?:(?:mcp(?:__|[._]))?nuphos-tools(?:__|[._]|: ))?research_(?:search|read_page)$/u
/** A page read carries its text, so a result can be long; past this it is not one of ours. */
const RESULT_MAX_CHARS = 400_000
const SOURCES_MAX = 10

function unpack(value: unknown): unknown {
  if (typeof value !== 'string' || value.length > RESULT_MAX_CHARS) return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** The tool's own payload, whether it came structured, as one text block or bare. */
export function payloadOf(output: unknown): Record<string, unknown> | null {
  const given = unpack(output) as Record<string, unknown> | null
  // OpenCode wraps the text as `{ metadata, output }`.
  const outer =
    given?.metadata && typeof given.output === 'string'
      ? (unpack(given.output) as Record<string, unknown> | null)
      : given
  const blocks = Array.isArray(outer) ? outer : outer?.content
  const block = Array.isArray(blocks)
    ? (blocks.find((one) => (one as { type?: unknown } | null)?.type === 'text') as
        { text?: unknown } | undefined)
    : undefined
  const inner = outer?.structuredContent ?? (block ? unpack(block.text) : outer)

  return inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : null
}

/** A real day, so formatting it for the screen never throws. */
function dayOf(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null
  const at = new Date(`${value}T00:00:00Z`)

  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value) ? value : null
}

const isoInstant = (value: unknown) =>
  typeof value === 'string' &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value
    ? value
    : undefined

export const sourceOutdated = (source: ResearchSource, now: number) =>
  source.refreshFailed === true || (!!source.validUntil && now >= Date.parse(source.validUntil))

function sourceOf(value: unknown, isManaged: boolean): ResearchSource[] {
  const item = value as Record<string, unknown> | null

  if (typeof item?.url !== 'string' || !URL.canParse(item.url)) return []
  const { protocol, hostname, href } = new URL(item.url)

  if (protocol !== 'https:' && protocol !== 'http:') return []
  const title = typeof item.title === 'string' ? item.title.trim() : ''
  const date = dayOf(item.date)
  const readAt = isManaged ? isoInstant(item.readAt) : undefined
  const validUntil = isManaged ? isoInstant(item.validUntil) : undefined

  return [
    {
      title: title || hostname,
      url: href,
      // Read from the address itself, so a page cannot name another site.
      domain: hostname.replace(/^www\./u, ''),
      ...(date ? { date } : {}),
      ...(readAt && validUntil && readAt < validUntil ? { readAt, validUntil } : {}),
      ...(isManaged && item.refreshFailed === true ? { refreshFailed: true as const } : {}),
    },
  ]
}

type ResearchPart = { toolName: string; state?: string; output?: unknown; errorText?: string }

export function readResearchSources(part: ResearchPart): ResearchSources | null {
  if (!TOOL.test(part.toolName) || part.state !== 'output-available') return null
  const payload = payloadOf(part.output)

  if (typeof payload?.service !== 'string' || !Array.isArray(payload.sources)) return null
  const isManaged = payload.service === 'Mexerica' && part.toolName.endsWith('research_read_page')
  const sources = payload.sources.slice(0, SOURCES_MAX).flatMap((item) => sourceOf(item, isManaged))

  return sources.length ? { service: payload.service.slice(0, 40), sources } : null
}

const NOT_SET_UP = /^research_(?:off|not_allowed|key_missing):/u

/** A search that did not run for lack of a service, a key or this Agent's permission to use it. */
export function researchNotSetUp(part: ResearchPart): boolean {
  if (!TOOL.test(part.toolName)) return false
  const output = unpack(part.output) as { content?: unknown } | unknown[] | null
  const blocks = Array.isArray(output) ? output : (output?.content ?? [])
  const said = [part.errorText, part.output, ...(Array.isArray(blocks) ? blocks : [])]

  return said.some((one) => {
    const text = (one as { text?: unknown } | null | undefined)?.text ?? one

    return typeof text === 'string' && NOT_SET_UP.test(text)
  })
}

/** A research call with a card of its own, so what it brought, or why it did not run, is not folded away. */
export const isResearchCardPart = (part: ResearchPart) =>
  readResearchSources(part) !== null || researchNotSetUp(part)
