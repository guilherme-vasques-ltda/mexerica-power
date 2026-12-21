import type { Message } from './model.ts'
import type { TurnInterruptedPart } from './parts.ts'

/**
 * The most recent interruption in the visible transcript; a stopped turn is not a failure.
 */
export function latestFailedPart(messages: Pick<Message, 'role' | 'parts'>[]): string | undefined {
  const reply = messages.at(-1)

  if (reply?.role !== 'assistant') return undefined
  const interrupted = reply.parts.findLast(
    (part): part is TurnInterruptedPart => part.type === 'turn-interrupted',
  )

  return interrupted?.reason !== 'cancelled' ? interrupted?.id : undefined
}
