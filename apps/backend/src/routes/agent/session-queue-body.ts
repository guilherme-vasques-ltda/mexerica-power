// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentChatBody } from './types'
import type { QueuedChatTurn } from '@/lib/agent/pending-message-types'

/** The /chat body a queued message is admitted with, as its device sent it. */
export function queuedChatBody(
  sessionId: string,
  teamId: string,
  chat: QueuedChatTurn,
): AgentChatBody {
  return {
    id: sessionId,
    teamId,
    messages: [chat.message],
    streamId: chat.streamId,
    clientCapabilities: { localTools: chat.localTools, secretCard: chat.secretCard },
    ...(chat.decisionReplyTo ? { decisionReplyTo: chat.decisionReplyTo } : {}),
  }
}

/**
 * Every reply to a send that waits in the queue: behind a busy session, an
 * offline Box, or an owner's approval. iOS and Android up to their current
 * releases read only an event stream: it ends this send cleanly, and their
 * idle poll follows the queued turn when it starts. Delete the stream once
 * both declare serverQueue.
 */
export function queuedChatReply(
  body: AgentChatBody,
  reply: { status: 'queued'; streamId: string },
): Response {
  if (body.clientCapabilities?.serverQueue === true) return Response.json(reply, { status: 202 })

  return new Response(`data: ${JSON.stringify({ type: 'atlas-stream-done' })}\n\n`, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' },
  })
}
