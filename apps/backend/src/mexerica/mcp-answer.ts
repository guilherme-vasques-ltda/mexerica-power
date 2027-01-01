// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { recordAgentEvent } from '@/lib/agent/db'
import { answerWithSameScreen } from '@/lib/agent/decision-same-screen'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { AppError } from '@/lib/errors'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import type { AgentConversation } from '@/lib/agent/db'
import type { ToolResult } from '@/lib/mcp/protocol'
import type { McpCallContext } from '@/mexerica/mcp-context'

export const mcpEventData = ({ client, cliToken }: McpCallContext) => ({
  via: 'mcp',
  ...(client?.name ? { client: client.name } : {}),
  ...(cliToken ? { cliTokenId: cliToken.principal.id } : {}),
})

/** The caller, or their Bot when they signed in with its agent token. */
export const attribute = (ctx: McpCallContext) =>
  createMessageMetadata(ctx.userId, 'nuphos', undefined, ctx.cliToken?.principal)

/**
 * An answer to an open question is not a message: the question is resolved and
 * the agent that asked is woken with it, as when a person answers its card.
 */
export async function answerQuestion(
  conversation: AgentConversation,
  teamId: string,
  requestId: string,
  text: string,
  ctx: McpCallContext,
): Promise<ToolResult> {
  try {
    const { sender } = await attribute(ctx)

    await answerWithSameScreen({
      conversation,
      requestId,
      answer: { text },
      actor: { id: ctx.userId, displayName: sender.displayName, avatarURL: sender.avatarURL },
      teamId,
    })
    recordAgentEvent({
      conversationId: conversation.sessionId,
      userId: ctx.userId,
      event: 'decision.answered',
      data: { requestId, ...mcpEventData(ctx) },
    })
  } catch (err) {
    if (err instanceof AppError) return toolError(err.message)
    throw err
  }

  return toolResult({
    status: 'running',
    session_id: conversation.sessionId,
    progress: {
      message: 'The answer was delivered and the Mexerica Agent carries on. Poll nuphos_check.',
    },
  })
}
