import { agentConversations } from '@/lib/agent/db/shared'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { agentRuns } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { AppError } from '@/lib/errors'

import { markedAgain, voiceOriginOf } from './origin'

/**
 * Settles whether a conversation is on a voice turn, once a turn's inputs are known: the message
 * that started it and what joined from the queue. Kept on the conversation itself, not on the
 * turn's context nor on a run, so it holds through a resumed turn, a run another replica adopted
 * and work the runtime goes on with by itself, with no time limit. A voice turn whose mark cannot
 * be written does not start.
 *
 * Only a request the owner typed in the signed-in app takes the marks away, and only once nothing
 * else runs in the conversation and no work from a live call waits in its queue: a trigger, a Task's report or a wakeup never does, and typing
 * while what was said is still being worked on leaves it held.
 */
export async function settleVoiceTurn(
  turn: { sessionId: string; userId: string; streamId?: string; typedByOwner: boolean },
  inputs: readonly { metadata?: unknown }[],
) {
  const said = inputs.flatMap((input) => voiceOriginOf(input.metadata) ?? [])
  const { sessionId } = turn

  if (said.length > 0) {
    const voiceTurn = { proven: said.every((origin) => origin.proven) }
    const written = await agentConversations().updateOne({ sessionId }, markedAgain({ voiceTurn }))

    if (written.matchedCount !== 1)
      throw new AppError(409, 'voice_turn_unmarked', 'This request could not start; send it again')

    return
  }
  if (!turn.typedByOwner) return
  // Read before anything is checked: a mark written from here on has another count and stays.
  const doc = (await agentConversations().findOne(
    { sessionId },
    { projection: { voiceSeq: 1 } },
  )) as { voiceSeq?: number } | null
  const voiceSeq = doc?.voiceSeq ?? { $exists: false }

  if ((await otherRunActive(turn)) || (await voiceWaits(turn))) return
  await agentConversations().updateOne(
    { sessionId, voiceSeq },
    { $unset: { voiceTurn: '', voiceBorn: '' } },
  )
}

/** Whether work that came from a live call still waits in this conversation's queue. */
async function voiceWaits(turn: { sessionId: string; userId: string }) {
  const waiting = await listPendingUserMessages(turn.userId, turn.sessionId)

  return waiting.some((message) => voiceOriginOf(message.metadata))
}

/** Whether anything but this turn's own run is active in the conversation, here or on another replica. */
async function otherRunActive(turn: { sessionId: string; userId: string; streamId?: string }) {
  for (const run of agentRuns.values())
    if (run.sessionId === turn.sessionId && !run.done && run.streamId !== turn.streamId) return true
  const shared = await getActiveAgentRunForSession(turn.userId, turn.sessionId)

  return Boolean(shared && shared.streamId !== turn.streamId)
}
