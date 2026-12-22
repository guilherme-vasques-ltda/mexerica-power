// MEP-1574: a note of a pause that waited in the queue still runs as the person who pressed the
// button, as one that started at once does.
import { EMPTY_REPLY_SENDER } from '@/mexerica/empty-reply/note'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export const TURN_PAUSE_SENDER = 'mexerica:turn-pause'

type NoteKind = 'continue' | 'reassign'

/** One note per pause and decision: a second delivery of it is the same message. */
export const pauseNoteId = (pauseId: string, kind: NoteKind) => `turn-pause-${pauseId}-${kind}`

export function pauseOfNote(messageId: string): { pauseId: string; kind: NoteKind } | null {
  const [, pauseId, kind] = /^turn-pause-(.+)-(continue|reassign)$/u.exec(messageId) ?? []

  return pauseId ? { pauseId, kind: kind as NoteKind } : null
}

type Noted = Pick<PendingUserMessage, 'source' | 'metadata'>

/** A stored message may predate or lack its metadata, so nothing is assumed of its shape. */
const senderOf = (message: Noted) =>
  (message.metadata as { sender?: { id?: unknown } } | undefined)?.sender?.id

/** A note a pause's button handed the Bot: it runs as its own turn, as the person who pressed. */
export const isPauseNote = (message: Noted) =>
  senderOf(message) === TURN_PAUSE_SENDER && message.source === 'agent.resource'

/** Notes that run as the person they carry: a pause's button, and the answer asked for (MEP-1739). */
const RUNS_AS_ITS_PERSON: readonly unknown[] = [TURN_PAUSE_SENDER, EMPTY_REPLY_SENDER]

/** The person behind a batch made only of such notes, or undefined for any other batch. */
export function pauseActorOf(batch: readonly PendingUserMessage[]): string | undefined {
  const [head] = batch

  if (!head?.actorUserId) return undefined

  return batch.every(
    (message) =>
      RUNS_AS_ITS_PERSON.includes(senderOf(message)) && message.actorUserId === head.actorUserId,
  )
    ? head.actorUserId
    : undefined
}
