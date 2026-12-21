import { isBotChat } from '@/lib/agent/db/archive'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'

import { ENGINE } from './report'

import type { ChatGrant } from './actions'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export function eligiblePublicSearchBot(
  bot: AgentConversation | null,
  userId: string,
  teamId: string,
): bot is AgentConversation {
  return (
    isLiveBotOf(bot, userId, teamId) &&
    bot.agentRuntime === ENGINE &&
    !bot.workspace &&
    !bot.external &&
    !bot.webhookId &&
    !bot.delegation &&
    !bot.parentSessionId
  )
}

export function livePublicSearchBot(
  bot: AgentConversation | null,
  userId: string,
  teamId: string,
  turn: string,
) {
  return (
    eligiblePublicSearchBot(bot, userId, teamId) &&
    bot.claudeCodePreviewContext?.activeTurnKey === turn &&
    bot.claudeCodePreviewContext.activeTurnOrigin === 'trigger' &&
    !bot.claudeCodePreviewContext.activeScheduledTriggerId
  )
}

export async function searchTurn(ctx: PreviewToolContext, grant: ChatGrant) {
  const { userId, teamId, sessionId } = ctx
  const channel = grant.channels[0]

  if (
    grant.publicSearch !== true ||
    (ctx.conversationOwnerUserId ?? userId) !== userId ||
    ctx.callerTurnKey !== grant.turn ||
    ctx.turnOrigin !== 'trigger' ||
    !channel ||
    grant.channels.length !== 1
  )
    return
  const filter = { sessionId, userId, teamId }
  const bot = await agentConversations().findOne(filter)
  const source = bot?.claudeCodePreviewContext?.notebookSource

  if (
    !bot ||
    source?.channelId !== channel ||
    !livePublicSearchBot(bot, userId, teamId, grant.turn) ||
    bot.runtimeId !== grant.runtime ||
    (await ownerBotChat(sessionId, userId)) !== channel
  )
    return
  const room = await agentConversations().findOne({
    sessionId: channel,
    userId,
    teamId,
    archivedAt: { $exists: false },
  })

  if (!room || !isBotChat(room) || room.agentSessionIds?.[0] !== sessionId) return
  const { streamId, messageId } = source

  return { bot, messageId, channel, active }

  async function active() {
    const count = await agentConversations().countDocuments(
      {
        ...filter,
        runtimeId: grant.runtime,
        archivedAt: { $exists: false },
        'claudeCodePreviewContext.activeTurnKey': grant.turn,
        'claudeCodePreviewContext.activeTurnOrigin': 'trigger',
        'claudeCodePreviewContext.notebookSource.streamId': streamId,
        'claudeCodePreviewContext.notebookSource.messageId': messageId,
        'claudeCodePreviewContext.notebookSource.channelId': channel,
      },
      { limit: 1 },
    )
    const run = count && (await activeRunForSession(userId, sessionId))

    if (!run || run.actorUserId !== userId || run.streamId !== streamId) return false
    const audience = await liveChannels(userId, run)

    return audience?.length === 1 && audience[0] === channel
  }
}
