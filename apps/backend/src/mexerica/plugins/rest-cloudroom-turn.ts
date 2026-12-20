// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
type Fields = {
  request_id?: unknown
  state?: unknown
  command?: unknown
  delta?: unknown
  text?: unknown
}

const active = new Set(['starting_turn', 'running'])
const ended = new Set([
  'completed',
  'interrupted',
  'cancelled',
  'failed',
  'unknown',
  'unknown_after_restart',
])

function fields(data: unknown): Fields {
  return typeof data === 'object' && data !== null ? (data as Fields) : {}
}

/**
 * Where a record moves this turn: it starts on its own turn state or delivery, and ends on its own
 * end or when another prompt really starts. Queue changes, cancels and guidance never end it.
 */
export function turn(
  kind: string,
  data: unknown,
  runId: string | undefined,
): 'start' | 'end' | undefined {
  const { request_id: request, state, command } = fields(data)

  if (typeof request !== 'string' || typeof state !== 'string') return undefined
  if (kind === 'state') {
    if (!active.has(state)) return undefined

    return request === runId ? 'start' : 'end'
  }
  if (kind !== 'receipt') return undefined
  if (request !== runId)
    return state === 'delivered' && (command ?? 'prompt') === 'prompt' ? 'end' : undefined
  if (state === 'accepted') return undefined

  return ended.has(state) ? 'end' : 'start'
}

/** A delta's text and whether it names this turn; `mine` is undefined when it names none. */
export function delta(data: unknown, runId: string | undefined) {
  const { delta: piece, text, request_id: request } = fields(data)
  const value = typeof piece === 'string' ? piece : typeof text === 'string' ? text : ''

  return { text: value, mine: typeof request === 'string' ? request === runId : undefined }
}
