// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { getTeamMembership } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { internalBot, internalChannel, internalGroup } from '@/mexerica/drive/turn-audience'

import type { PreviewToolContext } from '../preview-tool-context'

export type MemoryAudience = 'private' | 'shared-user' | 'team' | null

/** Read at execution and disclosure, never cache a private grant on tool assembly. */
export async function memoryAudience(
  ctx: PreviewToolContext,
  { internalDelegation = false, ownTopic = false } = {},
): Promise<MemoryAudience> {
  try {
    if (!ctx.turnKey) return null
    const [conversation, run, links] = await Promise.all([
      getConversationBySessionId(ctx.sessionId),
      activeRunForSession(ctx.conversationOwnerUserId ?? ctx.userId, ctx.sessionId),
      externalLinks([ctx.sessionId]),
    ])

    if (
      !conversation ||
      // Mexerica: a kept answer also reaches the owner's topics; nothing else asks for them.
      (conversation.botTopicOf !== undefined && !ownTopic) ||
      conversation.sessionId !== ctx.sessionId ||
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

    if (!channels || channels.length > 1 || ctx.slackThread) return null
    if (ctx.userId !== conversation.userId) return null
    const scheduled = origin === 'trigger' && !channels.length

    const room =
      internalDelegation &&
      conversation.parentSessionId &&
      conversation.projectBotId &&
      conversation.metadata?.source === 'agent.thread' &&
      !conversation.originChannelIds?.length
        ? { ...conversation, metadata: { ...conversation.metadata, source: 'app' } }
        : conversation

    if (!internal(room, ctx.teamId, links, scheduled ? 'cron' : 'app')) return null
    if (
      internalDelegation &&
      (room === conversation || channels.length || ctx.turnHuman || origin !== 'user')
    )
      return null
    if (conversation.kind === 'channel') {
      if (channels.length && channels[0] !== ctx.sessionId) return null
      if (scheduled) return null
      if (!isBotChat(conversation))
        return (await internalGroup(conversation, ctx.teamId)) ? 'team' : null
      const botId = conversation.agentSessionIds?.[0]

      return botId && (await internalBot({ ...ctx, sessionId: botId }, ctx.sessionId))
        ? 'private'
        : null
    }
    if (scheduled) {
      // Trigger origin alone includes webhooks and external events. Only a
      // single server-stamped cron fire may read team memory, never save it.
      const id = conversation.claudeCodePreviewContext?.activeScheduledTriggerId

      if (!id || !ObjectId.isValid(id)) return null
      const [schedule, member] = await Promise.all([
        agentTriggers().findOne(
          {
            _id: new ObjectId(id),
            teamId: ctx.teamId,
            userId: ctx.userId,
            targetSessionId: ctx.sessionId,
            triggerType: 'cron',
            enabled: true,
            databaseAlert: { $exists: false },
          },
          { projection: { _id: 1 } },
        ),
        getTeamMembership(ctx.userId, ctx.teamId),
      ])

      return schedule && member ? 'team' : null
    }
    if (channels.length && isBot(conversation)) {
      if (await internalBot(ctx, channels[0])) return 'private'

      return (await internalChannel(ctx, channels[0]!)) ? 'team' : null
    }
    if (channels.length && channels[0] !== ctx.sessionId) return null
    // Bots' own sessions are owner-only even if legacy sharing fields say otherwise.
    if (
      !isBot(conversation) &&
      (generalAccessOf(conversation) !== 'none' ||
        conversation.participantIds?.some((id) => id !== ctx.userId))
    )
      return origin === 'user' && !channels.length ? 'shared-user' : 'team'

    return origin === 'user' ? 'private' : null
  } catch {
    // Missing live evidence (including failed Slack/Redis reads) is not an owner grant.
    return null
  }
}
