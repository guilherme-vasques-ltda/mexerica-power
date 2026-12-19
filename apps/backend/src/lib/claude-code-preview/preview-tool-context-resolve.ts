// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Builds the PreviewToolContext for an MCP call, which only carries the
// conversation id: locale and the desktop's per-turn context come from the
// conversation doc, the Slack binding from the thread store.
import { getConversationBySessionId } from '@/lib/agent/db'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { coordinatorRole } from '@/mexerica/berga/role'

import type { PreviewToolContext } from './preview-tool-context'
import type { AgentSessionOrigin } from '@/lib/agent/message-origin'

export async function resolvePreviewToolContext(args: {
  userId: string
  conversationOwnerUserId?: string
  teamId: string
  sessionId: string
  tokenTurnKey?: string
  tokenTurnOrigin?: AgentSessionOrigin
}): Promise<PreviewToolContext> {
  const [conversation, thread] = await Promise.all([
    getConversationBySessionId(args.sessionId),
    getSlackAgentThreadBySessionId(args.sessionId).catch(() => null),
  ])
  const context = conversation?.claudeCodePreviewContext
  const bergaRole = coordinatorRole(conversation, args)

  return {
    userId: args.userId,
    ...(bergaRole ? { bergaRole } : {}),
    ...(args.conversationOwnerUserId
      ? { conversationOwnerUserId: args.conversationOwnerUserId }
      : {}),
    teamId: args.teamId,
    sessionId: args.sessionId,
    ...(bergaRole && context?.ownerRequestId ? { ownerRequestId: context.ownerRequestId } : {}),
    ...(context?.activeTurnKey ? { turnKey: context.activeTurnKey } : {}),
    ...(args.tokenTurnKey ? { callerTurnKey: args.tokenTurnKey } : {}),
    ...(context?.activeTurnOrigin ? { turnOrigin: context.activeTurnOrigin } : {}),
    ...(args.tokenTurnOrigin ? { callerTurnOrigin: args.tokenTurnOrigin } : {}),
    ...(context?.activeTurnHuman === true ? { turnHuman: true } : {}),
    ...(context?.localTools === true ? { localTools: true } : {}),
    ...(context?.secretCard === true ? { secretCard: true } : {}),
    ...(context?.chartTypes?.length ? { chartTypes: context.chartTypes } : {}),
    ...(context?.uiCatalog?.length ? { uiCatalog: context.uiCatalog } : {}),
    locale: conversation?.metadata?.locale ?? 'en',
    ...(conversation?.agentRuntime ? { agentRuntime: conversation.agentRuntime } : {}),
    ...(context?.diagramId ? { diagramId: context.diagramId } : {}),
    ...(thread
      ? {
          slackThread: {
            teamId: thread.slackWorkspaceId,
            channelId: thread.slackChannelId,
            threadTs: thread.slackThreadTs,
          },
        }
      : {}),
  }
}

/**
 * True when a turn-bound MCP token (`tky`/`tor`) no longer matches the session's
 * current active turn (`turnKey`/`turnOrigin`), so stale tool calls are rejected
 * before reaching any tool handler or guard.
 */
export function isStaleTurnBoundContext(
  ctx: Pick<PreviewToolContext, 'callerTurnKey' | 'callerTurnOrigin' | 'turnKey' | 'turnOrigin'>,
): boolean {
  if (ctx.callerTurnKey === undefined && ctx.callerTurnOrigin === undefined) return false
  if (!ctx.callerTurnKey || !ctx.turnKey || ctx.callerTurnKey !== ctx.turnKey) return true
  if (ctx.callerTurnOrigin !== undefined && ctx.callerTurnOrigin !== ctx.turnOrigin) return true

  return false
}
