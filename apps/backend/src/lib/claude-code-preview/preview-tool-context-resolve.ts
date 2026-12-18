// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Builds the PreviewToolContext for an MCP call, which only carries the
// conversation id: locale and the desktop's per-turn context come from the
// conversation doc, the Slack binding from the thread store.
import { getConversationBySessionId } from '@/lib/agent/db'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { coordinatorRole } from '@/mexerica/berga/role'

import type { PreviewToolContext } from './preview-tool-context'

export async function resolvePreviewToolContext(args: {
  userId: string
  conversationOwnerUserId?: string
  teamId: string
  sessionId: string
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
    ...(context?.activeTurnOrigin ? { turnOrigin: context.activeTurnOrigin } : {}),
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
