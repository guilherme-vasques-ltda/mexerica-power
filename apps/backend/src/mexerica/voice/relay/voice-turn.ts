import { agentConversations } from '@/lib/agent/db/shared'
import { agentRuns } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { AppError } from '@/lib/errors'

import { voiceOriginOf } from './origin'

/**
 * Settles whether a conversation is on a voice turn, once a turn's inputs are known: the message
 * that started it and what joined from the queue. Kept on the conversation itself, not on the
 * turn's context nor on a run, so it holds through a resumed turn, a run another replica adopted
 * and work the runtime goes on with by itself, with no time limit. A voice turn whose mark cannot
 * be written does not start.
 *
 * Only a request the owner typed in the signed-in app takes the marks away, and only once nothing
 * else runs in the conversation: a trigger, a Task's report or a wakeup never does, and typing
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
    const written = await agentConversations().updateOne({ sessionId }, { $set: { voiceTurn } })

    if (written.matchedCount !== 1)
      throw new AppError(409, 'voice_turn_unmarked', 'This request could not start; send it again')
  } else if (turn.typedByOwner && !(await otherRunActive(turn))) {
    await agentConversations().updateOne(
      { sessionId, $or: [{ voiceTurn: { $exists: true } }, { voiceBorn: true }] },
      { $unset: { voiceTurn: '', voiceBorn: '' } },
    )
  }
}

/** Whether anything but this turn's own run is active in the conversation, here or on another replica. */
async function otherRunActive(turn: { sessionId: string; userId: string; streamId?: string }) {
  for (const run of agentRuns.values())
    if (run.sessionId === turn.sessionId && !run.done && run.streamId !== turn.streamId) return true
  const shared = await getActiveAgentRunForSession(turn.userId, turn.sessionId)

  return Boolean(shared && shared.streamId !== turn.streamId)
}
