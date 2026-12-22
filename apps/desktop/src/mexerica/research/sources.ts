// The sources a research call brought back, read from its result to be shown under the answer.
export type ResearchSource = { title: string; url: string; domain: string; date?: string }
export type ResearchSources = { service: string; sources: ResearchSource[] }

const TOOL = /(?:^|__|: )research_(?:search|read_page)$/u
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
function payloadOf(output: unknown): Record<string, unknown> | null {
  const outer = unpack(output) as Record<string, unknown> | null
  const blocks = Array.isArray(outer) ? outer : outer?.content
  const block = Array.isArray(blocks)
    ? (blocks.find((one) => (one as { type?: unknown } | null)?.type === 'text') as
        { text?: unknown } | undefined)
    : undefined
  const inner = outer?.structuredContent ?? (block ? unpack(block.text) : outer)

  return inner && typeof inner === 'object' ? (inner as Record<string, unknown>) : null
}

function sourceOf(value: unknown): ResearchSource[] {
  const item = value as Record<string, unknown> | null

  if (typeof item?.url !== 'string' || !URL.canParse(item.url)) return []
  const { protocol, hostname, href } = new URL(item.url)

  if (protocol !== 'https:' && protocol !== 'http:') return []
  const title = typeof item.title === 'string' ? item.title.trim() : ''
  const dated = typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(item.date)

  return [
    {
      title: title || hostname,
      url: href,
      // Read from the address itself, so a page cannot name another site.
      domain: hostname.replace(/^www\./u, ''),
      ...(dated ? { date: item.date as string } : {}),
    },
  ]
}

type ResearchPart = { toolName: string; state?: string; output?: unknown }

export function readResearchSources(part: ResearchPart): ResearchSources | null {
  if (!TOOL.test(part.toolName) || part.state !== 'output-available') return null
  const payload = payloadOf(part.output)

  if (typeof payload?.service !== 'string' || !Array.isArray(payload.sources)) return null
  const sources = payload.sources.slice(0, SOURCES_MAX).flatMap(sourceOf)

  return sources.length ? { service: payload.service.slice(0, 40), sources } : null
}

/** A research call that brought sources: a card of its own, so the sources are never folded away. */
export const isResearchCardPart = (part: ResearchPart) => readResearchSources(part) !== null
