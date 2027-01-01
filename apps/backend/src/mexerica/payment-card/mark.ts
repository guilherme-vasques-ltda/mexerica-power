// The mark of one exact payment: it tells two calls apart without keeping what they say.
import { createHash } from 'node:crypto'

import { opened, plain } from '../berga/sent-line'

/** Kept with the card. It holds no amount, name or address. */
export type PaymentMark = {
  /** The tool as the AI named it, in plain letters. */
  tool: string
  /** One for each object of the call that may be what the service receives: some AIs wrap it. */
  calls: string[]
  /** When the payment it allowed left. */
  usedAt?: Date
  /**
   * Another payment came in its place, or the `same` one came again, and no yes let it out. Its card
   * may be open until then; once that has passed, it was refused or nobody answered.
   */
  held?: { until: Date; same?: true }
}

const MAX_TOOL = 200
const MAX_WRAPS = 4

const inOrder = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(inOrder)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([key, one]) => [key, inOrder(one)]),
        )
      : value

/** Tied to the conversation, so the same payment reads differently elsewhere. */
export const hashed = (sessionId: string, args: unknown) =>
  createHash('sha256')
    .update(JSON.stringify([sessionId, inOrder(args ?? {})]))
    .digest('hex')

/** The call itself, and what it carries under one of the names an AI wraps a call in. */
function wrapped(args: unknown): unknown[] {
  const found: unknown[] = [args]

  for (const one of found) {
    if (found.length > MAX_WRAPS) break
    if (!one || typeof one !== 'object') continue
    for (const [name, value] of Object.entries(one))
      if (/^(?:arguments|args|input|parameters|params)$/iu.test(name)) {
        const inner = opened(value)

        if (inner && typeof inner === 'object') found.push(inner)
      }
  }

  return found
}

export const markOf = (sessionId: string, tool: string, args: unknown): PaymentMark => ({
  tool: plain(tool).slice(-MAX_TOOL),
  calls: wrapped(args).map((one) => hashed(sessionId, one)),
})
