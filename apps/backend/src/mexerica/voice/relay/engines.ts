import { randomUUID } from 'node:crypto'

import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import { turnInterruptedPart } from '@/lib/claude-code-preview/preview-transcript'
import { AppError } from '@/lib/errors'
import { isBerga, isBergaSession } from '@/mexerica/berga/marker'

import { provenVoiceEngines } from './engine-list'
import { voiceMarked } from './origin'

/** Whether a turn started from a live call may run on this engine (engine-list.ts). */
export const voiceEngineOpen = (engine: string | undefined) =>
  engine !== undefined && provenVoiceEngines().includes(engine)

/** Whether a request said in a call may be sent to this conversation at all. */
export async function takesVoice(sessionId: string) {
  const conversation = await agentConversations().findOne(
    { sessionId },
    { projection: { agentRuntime: 1, 'metadata.source': 1 } },
  )

  return !isBerga(conversation) && voiceEngineOpen(conversation?.agentRuntime)
}

/**
 * Stops a turn that came from a live call on an engine outside the list, as it is prepared and
 * against the engine it really runs on: a request that waited in the queue, work handed to a
 * conversation on another engine, and anything else nobody typed in a conversation that is held.
 * The owner's own typed request runs wherever the conversation is, alone: a turn in which it comes
 * with something said in a call is stopped too.
 *
 * What is stopped is also closed. Its input was stored before the turn was prepared, and the last
 * messages of a conversation with no answer after them are what the next turn answers. So an
 * answer is stored after it, saying it did not run: the next request the owner types is prepared
 * alone, and what was refused stays in the history as it was, never as an instruction again.
 */
export async function refuseClosedEngine(
  turn: { sessionId: string; userId: string; typedByOwner: boolean; engine?: string },
  said: boolean,
) {
  if (!said && turn.typedByOwner) return
  // A conversation with no record yet (a first turn) holds nothing: only a mark that is there stops it.
  const source = (await credentialSourceOf(turn.sessionId))?.sessionId

  if (!said && !(await voiceMarked(turn.sessionId, source))) return
  if (
    voiceEngineOpen(turn.engine) &&
    !(await isBergaSession(turn.sessionId)) &&
    !(source && source !== turn.sessionId && (await isBergaSession(source)))
  )
    return
  await closeRefused(turn)
  throw new AppError(409, 'voice_engine_closed', NOT_RUN)
}

const NOT_RUN = 'This request was not run. Type it in the app.'

async function closeRefused(turn: { sessionId: string; userId: string }) {
  const id = `${randomUUID()}:refused`
  const conversation = await agentConversations().findOne(
    { sessionId: turn.sessionId },
    { projection: { teamId: 1 } },
  )
  // `code` lets an app say this in the person's language; one that does not know it shows the reason.
  const part = {
    ...turnInterruptedPart(id, { reason: 'cancelled', message: NOT_RUN }),
    code: 'voice_engine_closed',
  }

  await appendTranscriptMessages({
    sessionId: turn.sessionId,
    userId: turn.userId,
    teamId: conversation?.teamId,
    title: '',
    firstMessage: '',
    messages: [{ id, role: 'assistant', parts: [part] }] as never,
    preserveTitle: true,
  })
}
