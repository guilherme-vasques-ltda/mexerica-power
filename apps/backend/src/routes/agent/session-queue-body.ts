// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { normalizeClientChartTypes } from '@/mexerica/chat-ui/chart-capabilities'
import { normalizeDirectChatUiCatalog } from '@/mexerica/chat-ui/ui-catalog-capabilities'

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
  first = false,
): AgentChatBody {
  return {
    id: sessionId,
    teamId,
    messages: [chat.message],
    streamId: chat.streamId,
    ...(first && chat.initialSessionConfig
      ? { initialSessionConfig: chat.initialSessionConfig }
      : {}),
    clientCapabilities: {
      localTools: chat.localTools,
      secretCard: chat.secretCard,
      actionUndo: chat.actionUndo,
      taskUndo: chat.taskUndo,
      ...(chat.chartTypes?.length ? { chartTypes: chat.chartTypes } : {}),
      ...(chat.uiCatalog?.length ? { uiCatalog: chat.uiCatalog } : {}),
      ...(chat.turnPause ? { turnPause: true } : {}),
    },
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
  const chartTypes = normalizeClientChartTypes(capabilities?.chartTypes)
  const uiCatalog = normalizeDirectChatUiCatalog(capabilities?.uiCatalog)
  const decisionReplyTo = decisionReplyOf(body)

  return {
    locale,
    localTools: capabilities?.localTools === true,
    ...(capabilities?.secretCard === true ? { secretCard: true } : {}),
    ...(capabilities?.actionUndo === true ? { actionUndo: true } : {}),
    ...(capabilities?.taskUndo === true ? { taskUndo: true } : {}),
    ...(chartTypes ? { chartTypes } : {}),
    ...(uiCatalog ? { uiCatalog } : {}),
    ...(capabilities?.turnPause === true ? { turnPause: true as const } : {}),
    ...(decisionReplyTo ? { decisionReplyTo } : {}),
    currentUrl:
      c.req.header('X-Atlas-Url') ?? c.req.header('referer') ?? c.req.header('origin') ?? null,
    ...(kubeContext ? { kubeContext } : {}),
    ...(canvasContext ? { canvasContext } : {}),
    ...(diagramId ? { diagramId } : {}),
  }
}
