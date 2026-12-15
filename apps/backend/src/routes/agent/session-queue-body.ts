// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { decisionReplyOf } from './decision-reply'

import type { QueueableChat } from './session-queue-turn'
import type { Context } from 'hono'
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

/** The per-turn desktop context a queued send runs with later. */
export function queuedChatContext(
  c: Context,
  locale: string,
  body: Pick<AgentChatBody, 'clientCapabilities' | 'decisionReplyTo'>,
  kubeContext: string | undefined,
): QueueableChat['context'] {
  const canvasContext = c.req.header('X-Atlas-Canvas')
  const diagramId = c.req.header('X-Atlas-Diagram-Id')?.trim()
  const capabilities = body.clientCapabilities
  const decisionReplyTo = decisionReplyOf(body)

  return {
    locale,
    localTools: capabilities?.localTools === true,
    ...(capabilities?.secretCard === true ? { secretCard: true } : {}),
    ...(decisionReplyTo ? { decisionReplyTo } : {}),
    currentUrl:
      c.req.header('X-Atlas-Url') ?? c.req.header('referer') ?? c.req.header('origin') ?? null,
    ...(kubeContext ? { kubeContext } : {}),
    ...(canvasContext ? { canvasContext } : {}),
    ...(diagramId ? { diagramId } : {}),
  }
}
