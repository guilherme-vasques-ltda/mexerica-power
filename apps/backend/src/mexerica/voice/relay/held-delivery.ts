import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { AppError } from '@/lib/errors'

import { passVoiceMark } from './origin'

/**
 * Starts the turn for work one conversation hands to another, as `startConversationTurn` does, with
 * the voice mark passed on first: when its sender is on a turn started from a live call, the
 * conversation that receives it is marked and so is the message, before anything is claimed, queued
 * or run. A delivery whose sender cannot be told, or whose mark cannot be read or written, does not
 * start.
 */
export async function startHeldTurn(
  ...[data, target, text, source, metadata]: Parameters<typeof startConversationTurn>
) {
  const from = metadata.sourceSessionId

  if (!from) throw new AppError(409, 'voice_turn_unmarked', 'This request could not start')
  const { voice } = await passVoiceMark({
    source: { sessionId: from },
    target: { sessionId: data.targetSessionId },
  })

  return startConversationTurn(data, target, text, source, { ...metadata, ...voice })
}
