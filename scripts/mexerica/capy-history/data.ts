// Invented, deterministic transcripts and the constants of the measurement.

export const OPENINGS = 200
export const SEED = 'measure-capy-history-v1'
export const MEDIAN_MS = 120
export const P95_MS = 400
export const Z95 = 1.6448536269514722
export const MU = Math.log(MEDIAN_MS)
export const SIGMA = (Math.log(P95_MS) - MU) / Z95
export const REVISION = 'ab'.repeat(32)
export const CAPTAIN_ID = 'captain_measure'
export const PROJECT_ID = 'project_measure'
export const KEY = 'fictitious-key-not-for-authentication'
const SENTENCE = 'The orchard count is steady and the crates are labelled. '

type Source = 'user' | 'assistant' | 'tool'
export type Event = { id: string; source: Source; text: string }
export type HistoryName = 'short' | 'long' | 'tool-tail'
export type Call = { path: string; start: number; end: number; bytes: number; delayMs: number }

export const captain = {
  id: CAPTAIN_ID,
  name: 'Orchard',
  description: 'A fictional captain used only by this measurement.',
  projectId: PROJECT_ID,
  status: 'idle' as const,
  archived: false,
}

export function eventId(index: number) {
  return index.toString(36).padStart(26, '0')
}

function sourceAt(index: number, name: HistoryName, length: number): Source {
  if (name === 'tool-tail' && index >= length - 200) return index % 10 === 0 ? 'assistant' : 'tool'
  const slot = index % 5

  if (slot === 2) return 'tool'
  if (slot === 0 || slot === 3) return 'user'

  return 'assistant'
}

function textAt(index: number, source: Source) {
  const long = source === 'assistant' && index % 11 === 0
  const chars = long ? 6000 + (index % 5) * 800 : 48 + (index % 17) * 18
  let text = `${source} ${String(index)}: `

  while (text.length < chars) text += SENTENCE

  return text.slice(0, chars)
}

function buildHistory(name: HistoryName, length: number): Event[] {
  return Array.from({ length }, (_, index) => {
    const source = sourceAt(index, name, length)

    return { id: eventId(index), source, text: textAt(index, source) }
  })
}

export const histories: Record<HistoryName, Event[]> = {
  short: buildHistory('short', 12),
  long: buildHistory('long', 5000),
  'tool-tail': buildHistory('tool-tail', 5000),
}

export function page(events: Event[], params: URLSearchParams) {
  const limit = Math.min(200, Math.max(1, Number(params.get('limit') ?? 40)))
  const before = params.get('before')
  const after = params.get('after')
  let chosen: Event[]

  if (before) chosen = events.filter((item) => item.id < before).slice(-limit)
  else if (after) chosen = events.filter((item) => item.id > after).slice(0, limit)
  else chosen = events.slice(0, limit)
  const first = chosen[0]
  const last = chosen.at(-1)
  const older = first ? events.some((item) => item.id < first.id) : false
  const newer = last ? events.some((item) => item.id > last.id) : false

  return {
    items: chosen,
    cursor: newer && last ? last.id : null,
    beforeCursor: older && first ? first.id : null,
  }
}
