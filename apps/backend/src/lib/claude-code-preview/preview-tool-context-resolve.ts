// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Builds the PreviewToolContext for an MCP call, which only carries the
// conversation id: locale and the desktop's per-turn context come from the
// conversation doc, the Slack binding from the thread store.
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { coordinatorRole } from '@/mexerica/berga/role'
import { isSkybergaChat } from '@/mexerica/skyberga/chat-marker'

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
  const own =
    conversation?.sessionId === args.sessionId &&
    conversation.teamId === args.teamId &&
    conversation.userId === args.userId &&
    (!args.conversationOwnerUserId || args.conversationOwnerUserId === args.userId)

  return {
    userId: args.userId,
    ...(bergaRole ? { bergaRole } : {}),
    ...(own && isBot(conversation) ? { browserBotId: args.sessionId } : {}),
    ...(own && isSkybergaChat(conversation) ? { skybergaChat: true } : {}),
    ...(args.conversationOwnerUserId
      ? { conversationOwnerUserId: args.conversationOwnerUserId }
      : {}),
    teamId: args.teamId,
    sessionId: args.sessionId,
    ...(bergaRole && context?.ownerRequestId ? { ownerRequestId: context.ownerRequestId } : {}),
    ...(context?.activeTurnKey ? { turnKey: context.activeTurnKey } : {}),
    ...(args.tokenTurnKey ? { callerTurnKey: args.tokenTurnKey } : {}),
    ...(context?.activeTurnOrigin ? { turnOrigin: context.activeTurnOrigin } : {}),
    ...(context?.activePackageConnections ? { packageRoutine: true as const } : {}),
    ...(context?.activePackageTurn ? { packageTurn: true as const } : {}),
    ...(args.tokenTurnOrigin ? { callerTurnOrigin: args.tokenTurnOrigin } : {}),
    ...(context?.activeTurnHuman === true ? { turnHuman: true } : {}),
    ...(own && context?.activeTurnHuman && context.activeTurnKey && context.activeLookupLimit
      ? { lookupLimit: context.activeLookupLimit }
      : {}),
    ...(context?.activeTurnKey && context.botTopicAnswerOnly ? { botTopicAnswerOnly: true } : {}),
    ...(context?.localTools === true ? { localTools: true } : {}),
    ...(context?.secretCard === true ? { secretCard: true } : {}),
    ...(context?.actionUndo === true ? { actionUndo: true } : {}),
    ...(context?.taskUndo === true ? { taskUndo: true } : {}),
    ...(context?.chartTypes?.length ? { chartTypes: context.chartTypes } : {}),
    ...(context?.uiCatalog?.length ? { uiCatalog: context.uiCatalog } : {}),
    locale: conversation?.metadata?.locale ?? 'en',
    ...(conversation?.runtimeId ? { runtimeId: conversation.runtimeId } : {}),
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
 * True when a turn-bound MCP token (`tky`/`tor`) was superseded by another active
 * turn (`turnKey`/`turnOrigin`), or when no active turn is present and the caller
 * explicitly requires one (e.g. `update_session_checkpoint`). Autonomous turns
 * reuse the session's MCP token after `clearActiveTurn`, so general tools remain
 * callable when `turnKey` is absent.
 */
export function isStaleTurnBoundContext(
  ctx: Pick<PreviewToolContext, 'callerTurnKey' | 'callerTurnOrigin' | 'turnKey' | 'turnOrigin'>,
  options?: { requireActiveTurn?: boolean },
): boolean {
  if (ctx.callerTurnKey === undefined && ctx.callerTurnOrigin === undefined) return false
  if (!ctx.callerTurnKey) return true
  if (!ctx.turnKey) return Boolean(options?.requireActiveTurn)
  if (ctx.callerTurnKey !== ctx.turnKey) return true
  if (ctx.callerTurnOrigin !== undefined && ctx.callerTurnOrigin !== ctx.turnOrigin) return true

  return false
}
