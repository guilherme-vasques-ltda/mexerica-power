// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { internalChannel } from '@/mexerica/drive/turn-audience'

import type { PreviewToolContext } from '../preview-tool-context'

export type MemoryAudience = 'private' | 'shared-user' | 'team' | null

/** Read at execution and disclosure, never cache a private grant on tool assembly. */
export async function memoryAudience(ctx: PreviewToolContext): Promise<MemoryAudience> {
  try {
    if (!ctx.turnKey) return null
    const [conversation, run, slack] = await Promise.all([
      getConversationBySessionId(ctx.sessionId),
      activeRunForSession(ctx.conversationOwnerUserId ?? ctx.userId, ctx.sessionId),
      getSlackAgentThreadBySessionId(ctx.sessionId),
    ])

    if (
      !conversation ||
      conversation.teamId !== ctx.teamId ||
      conversation.userId !== (ctx.conversationOwnerUserId ?? ctx.userId) ||
      conversation.claudeCodePreviewContext?.activeTurnKey !== ctx.turnKey ||
      !run ||
      run.actorUserId !== ctx.userId
    )
      return null
    const origin = conversation.claudeCodePreviewContext?.activeTurnOrigin

    if (origin !== 'user' && origin !== 'trigger') return null
    const channels = await liveChannels(conversation.userId, run)

    if (
      !channels ||
      channels.length > 1 ||
      slack ||
      ctx.slackThread ||
      conversation.external ||
      conversation.archivedAt
    )
      return null
    if (ctx.userId !== conversation.userId) return null
    if (channels.length && isBot(conversation)) {
      if ((await ownerBotChat(ctx.sessionId, ctx.userId)) === channels[0]) return 'private'

      return (await internalChannel(ctx, channels[0]!)) ? 'team' : null
    }
    if (channels.length && channels[0] !== ctx.sessionId) return null
    // Bots' own sessions are owner-only even if legacy sharing fields say otherwise.
    if (
      !isBot(conversation) &&
      (generalAccessOf(conversation) !== 'none' ||
        conversation.participantIds?.some((id) => id !== ctx.userId))
    )
      return origin === 'user' && !channels.length && conversation.kind !== 'channel'
        ? 'shared-user'
        : 'team'
    if (conversation.kind === 'channel') {
      const botId = conversation.agentSessionIds?.length === 1 && conversation.agentSessionIds[0]
      const bot = botId ? await getConversationBySessionId(botId) : null

      return bot?.userId === ctx.userId &&
        bot.teamId === ctx.teamId &&
        (!channels.length || channels[0] === ctx.sessionId) &&
        (await ownerBotChat(bot.sessionId, ctx.userId)) === ctx.sessionId
        ? 'private'
        : 'team'
    }

    return origin === 'user' ? 'private' : null
  } catch {
    // Missing live evidence (including failed Slack/Redis reads) is not an owner grant.
    return null
  }
}
