import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getConversation } from '@/lib/agent/db'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { isBerga } from '@/mexerica/berga/marker'
import { handOverVoiceRequest } from '@/mexerica/voice/relay/call-requests'
import { saidByVoice } from '@/mexerica/voice/relay/voice-mark'

import { admitChatPost } from './chat-post-admission'
import { resolveChatTurnRuntime } from './chat-responses-attachments'
import { isQueued } from './session-queue-sign-in'
import { launchQueuedChatTurn } from './session-queue-turn'

import type { Sent, VoiceCall } from '@/mexerica/voice/relay/chat'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

/**
 * What the person said in their call, sent as the app's own send: the same admission, queue,
 * runtime, session, tools and permissions as a message they type, and the same standing as their
 * own request. Whoever opened the call is its author (a product decision); the relay checked right
 * before this that their sign-in is live and that they own the conversation and may write in it.
 * Null when the chat did not take it.
 */
export async function sendSpoken(call: VoiceCall, text: string): Promise<Sent | null> {
  const { userId, sessionId, teamId } = call
  const conversation = await getConversation(sessionId, userId, teamId)

  if (!conversation || conversation.userId !== userId) return null
  if (isBerga(conversation) && config.mexericaVoice.berga !== true) return { id: '', closed: true }
  if (call.id && conversation.mexericaProjectId !== call.projectId) return null

  return config.mexericaVoice.requests
    ? handOverVoiceRequest(call, text, (id, streamId) =>
        dispatchSpoken(call, text, conversation, id, streamId),
      )
    : dispatchSpoken(call, text, conversation, randomUUID(), randomUUID())
}

async function dispatchSpoken(
  call: VoiceCall,
  text: string,
  conversation: AgentConversation,
  id: string,
  streamId: string,
): Promise<Sent | null> {
  const { userId, sessionId, teamId } = call
  const metadata = saidByVoice(await createMessageMetadata(userId, 'nuphos'), {
    provider: call.provider ?? 'unknown',
    proven: call.provider === 'openai',
  })
  const message: UIMessage = { id, role: 'user', metadata, parts: [{ type: 'text', text }] }
  const context = {
    locale: call.language ?? conversation.metadata?.locale ?? 'en-US',
    localTools: false,
    signedIn: true as const,
  }
  const send = {
    requestId: randomUUID(),
    userId,
    runOwnerUserId: userId,
    sessionId,
    teamId,
    streamId,
    body: { id: sessionId, ...(teamId ? { teamId } : {}), messages: [message], streamId },
    readOnlyResume: false,
    conversation,
    clientView: [message],
    credentialAccess: undefined,
    context,
  }

  if (isQueued(await resolveChatTurnRuntime(send, false))) return { id, queued: true }
  const admitted = await admitChatPost(send, undefined, false)

  if (admitted instanceof Response) return { id, queued: true }
  const release = admitted.releaseAgentRunClaim ?? (() => {})
  const item = {
    ...(admitted.queuedItem ?? {
      ...buildPendingUserMessage({
        renderedText: text,
        source: 'app',
        actorUserId: userId,
        metadata,
      }),
      id,
    }),
    chat: { ...context, streamId, message },
  }

  try {
    await launchQueuedChatTurn(conversation, item, release, true)
  } catch (error) {
    release()
    throw error
  }

  return { id }
}
