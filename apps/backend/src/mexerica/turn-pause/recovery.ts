// MEP-1574: a button that took a pause and never finished (its process went away) must neither keep
// the queue nor lose the decision. Whoever reads the pause after the holder's lease settles it:
// decided when the note did reach its conversation, and open again for a person otherwise.
import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { readPendingUserMessages } from '@/lib/agent/pending-queue'

import { pauseNoteId } from './actor'
import { finishTurnPause, holdingPauseOfSession, reopenTurnPause } from './store'

import type { TurnPause } from './store'

/** Whether the note of this decision is in its conversation; null when the queue cannot be read. */
async function noteDelivered(pause: TurnPause): Promise<boolean | null> {
  if (pause.status === 'cancelling') return false
  const messageId = pauseNoteId(pause._id, pause.status === 'reassigning' ? 'reassign' : 'continue')
  const sessionId = pause.targetSessionId ?? pause.sessionId
  const target = await getConversationBySessionId(sessionId)

  if (!target) return false
  const queue = await readPendingUserMessages(target.userId, sessionId)

  if (queue === null) return null
  if (queue.some((message) => message.id === messageId)) return true

  return Boolean(
    await agentMessages().findOne(
      { sessionId, userId: target.userId, messageId },
      { projection: { _id: 1 } },
    ),
  )
}

/** The pause that holds this session now, after settling one whose holder went away. */
export async function currentPause(sessionId: string, now = new Date()): Promise<TurnPause | null> {
  const pause = await holdingPauseOfSession(sessionId, now)

  if (!pause?.leaseUntil || pause.leaseUntil > now) return pause
  const delivered = await noteDelivered(pause)

  if (delivered === null) return pause
  await (delivered ? finishTurnPause(pause, now) : reopenTurnPause(pause))

  return holdingPauseOfSession(sessionId, now)
}
