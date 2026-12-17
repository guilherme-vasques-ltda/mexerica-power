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

  const turnKey = args.tokenTurnKey ?? context?.activeTurnKey
  const turnOrigin = args.tokenTurnOrigin ?? context?.activeTurnOrigin

  return {
    userId: args.userId,
    ...(bergaRole ? { bergaRole } : {}),
    ...(args.conversationOwnerUserId
      ? { conversationOwnerUserId: args.conversationOwnerUserId }
      : {}),
    teamId: args.teamId,
    sessionId: args.sessionId,
    ...(bergaRole && context?.ownerRequestId ? { ownerRequestId: context.ownerRequestId } : {}),
    ...(turnKey ? { turnKey } : {}),
    ...(args.tokenTurnKey ? { callerTurnKey: args.tokenTurnKey } : {}),
    ...(turnOrigin ? { turnOrigin } : {}),
    ...(args.tokenTurnOrigin ? { callerTurnOrigin: args.tokenTurnOrigin } : {}),
    ...(context?.activeTurnHuman === true ? { turnHuman: true } : {}),
    ...(context?.localTools === true ? { localTools: true } : {}),
    ...(context?.secretCard === true ? { secretCard: true } : {}),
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
