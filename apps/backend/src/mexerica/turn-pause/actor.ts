// MEP-1574: a note of a pause that waited in the queue still runs as the person who pressed the
// button, as one that started at once does.
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

export const TURN_PAUSE_SENDER = 'mexerica:turn-pause'

/** A stored message may predate or lack its metadata, so nothing is assumed of its shape. */
const senderOf = (message: PendingUserMessage) =>
  (message.metadata as { sender?: { id?: unknown } } | undefined)?.sender?.id

/** A note a pause's button handed the Bot: it runs as its own turn, as the person who pressed. */
export const isPauseNote = (message: PendingUserMessage) =>
  senderOf(message) === TURN_PAUSE_SENDER && message.source === 'agent.resource'

/** The person behind a batch made only of pause notes, or undefined for any other batch. */
export function pauseActorOf(batch: readonly PendingUserMessage[]): string | undefined {
  const [head] = batch

  if (!head?.actorUserId) return undefined

  return batch.every(
    (message) =>
      senderOf(message) === TURN_PAUSE_SENDER && message.actorUserId === head.actorUserId,
  )
    ? head.actorUserId
    : undefined
}
