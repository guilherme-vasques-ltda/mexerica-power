import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { provenVoiceEngines } from './engine-list'
import { voiceMarked } from './origin'

/** Whether a turn started from a live call may run on this engine (engine-list.ts). */
export const voiceEngineOpen = (engine: string | undefined) =>
  engine !== undefined && provenVoiceEngines().includes(engine)

/** Whether a request said in a call may be sent to this conversation at all. */
export async function takesVoice(sessionId: string) {
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { agentRuntime: 1 } },
  )

  return voiceEngineOpen(conversation?.agentRuntime)
}

/**
 * Stops a turn that came from a live call on an engine outside the list, as it is prepared and
 * against the engine it really runs on: a request that waited in the queue, work handed to a
 * conversation on another engine, and anything else nobody typed in a conversation that is held.
 * The owner's own typed request runs wherever the conversation is.
 */
export async function refuseClosedEngine(
  turn: { sessionId: string; typedByOwner: boolean; engine?: string },
  said: boolean,
) {
  if (turn.typedByOwner || voiceEngineOpen(turn.engine)) return
  const source = (await credentialSourceOf(turn.sessionId))?.sessionId

  if (said || (await voiceMarked(turn.sessionId, source)))
    throw new AppError(409, 'voice_engine_closed', 'Type this request in the app')
}
