// "I don't understand" on a question card (MEP-1740): the person asks the Bot to say its open
// question again in plain words. What is kept beside the question says only whether an explanation
// is on its way and what it said. It is never an answer: the question stays open, as it was asked.
import type { InputRequest } from '@/lib/agent/db/pending-decision'

/** Marks a request that has a card of its own, answered in its own way (a secret, a connection, a desktop, a plan). */
export const OWN_CARD_FIELDS = [
  'planId',
  'mexericaConnect',
  'mexericaSettings',
  'secretName',
  'secretDestination',
  'fields',
  'desktop',
  'providers',
  'credentials',
] as const

const CATEGORIES = new Set(['preference', 'approval', 'risk_tradeoff', 'integration'])

/** How many explanations one question gets: past it the person answers in words or dismisses. */
export const EXPLANATIONS_MAX = 3
/** An explanation that has not come by then can be asked for again. */
export const EXPLAIN_STALE_MS = 10 * 60_000

/** Kept on the open request; never sent as it is. */
export type StoredExplanation = {
  /** When it was asked for, until it is written or its turn ends without one. */
  pendingAt?: Date
  /** The message that woke the Bot, so a second tap never wakes it twice. */
  messageId?: string
  /** The latest explanation, and how many were written. */
  text?: string
  written?: number
}

/** What clients read. Absent where it cannot be asked for, as from a server without it. */
export type PublicExplanation = { status: 'available' | 'pending' | 'used'; text?: string }

/** A plain question card, in a conversation that takes the Bot's own wakes (a topic takes only answers). */
export function explainable(request: InputRequest, botTopicOf?: unknown): boolean {
  return (
    !botTopicOf &&
    CATEGORIES.has(request.category) &&
    OWN_CARD_FIELDS.every((field) => (request as Record<string, unknown>)[field] === undefined)
  )
}

export function explanationPending(request: Pick<InputRequest, 'explain'>, now = Date.now()) {
  const at = request.explain?.pendingAt

  return at !== undefined && now - new Date(at).getTime() < EXPLAIN_STALE_MS
}

export function publicExplanation(
  request: InputRequest,
  botTopicOf?: unknown,
): PublicExplanation | undefined {
  if (!explainable(request, botTopicOf)) return undefined
  const { text, written = 0 } = request.explain ?? {}
  const status = explanationPending(request)
    ? 'pending'
    : written < EXPLANATIONS_MAX
      ? 'available'
      : 'used'

  return { status, ...(text ? { text } : {}) }
}
