// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { memoryAllowed } from '@/mexerica/memory-control/settings'

import { hasOwnedBotAudience, humanGrant } from './access'
import { signedInOwnerPost } from './post'

import type { Grant } from './access'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

async function live(userId: string, sessionId: string) {
  const run = await activeRunForSession(userId, sessionId)

  if (!run || run.actorUserId !== userId) return

  return { streamId: run.streamId, channels: await liveChannels(userId, run) }
}
export type Live = typeof live

async function activeSource(ctx: PreviewToolContext) {
  const { userId, teamId, sessionId, turnKey, turnOrigin } = ctx

  if (
    !turnKey ||
    !turnOrigin ||
    ctx.slackThread ||
    ctx.bergaRole === 'leader' ||
    (ctx.conversationOwnerUserId ?? userId) !== userId
  )
    return
  // An ordinary task never needs a runtime or roster lookup.
  const bot = await agentConversations().findOne(
    { sessionId, userId, teamId, avatar: { $exists: true } },
    {
      projection: {
        kind: 1,
        avatar: 1,
        claudeCodePreviewContext: 1,
        archivedAt: 1,
        external: 1,
        parentSessionId: 1,
        webhookId: 1,
        delegation: 1,
      },
    },
  )
  const active = bot?.claudeCodePreviewContext
  const stamp = active?.notebookSource

  if (
    !bot ||
    !isBot(bot) ||
    !stamp?.messageId ||
    active?.activeTurnKey !== turnKey ||
    active.activeTurnOrigin !== turnOrigin ||
    active.activeScheduledTriggerId ||
    bot.archivedAt ||
    bot.external ||
    bot.parentSessionId ||
    bot.webhookId ||
    bot.delegation
  )
    return

  return { active, stamp, turnKey, turnOrigin }
}

async function ownerChat(
  { userId, teamId, sessionId }: PreviewToolContext,
  channelId: string,
  room: AgentConversation,
) {
  return (
    isBotChat(room) &&
    room.userId === userId &&
    room.generalAccess === 'none' &&
    internal(room, teamId, await externalLinks([channelId])) &&
    (await ownerBotChat(sessionId, userId)) === channelId
  )
}

async function sourceIsLive(
  ctx: PreviewToolContext,
  stamp: { channelId?: string; streamId: string },
  current: Live,
) {
  const run = await current(ctx.userId, ctx.sessionId)

  return (
    !!run?.channels &&
    stamp.streamId === run.streamId &&
    run.channels.length <= 1 &&
    run.channels[0] === stamp.channelId
  )
}

/** Authorship of the active private-chat turn is independent of notebook preferences. */
export async function signedInOwnerDmTurn(ctx: PreviewToolContext): Promise<boolean> {
  if (ctx.turnOrigin !== 'trigger') return false
  try {
    const source = await activeSource(ctx)
    const channelId = source?.stamp.channelId

    if (!source || !channelId) return false
    const { userId, teamId, sessionId } = ctx
    const room = await agentConversations().findOne({
      sessionId: channelId,
      teamId,
      kind: 'channel',
    })

    return (
      !!room &&
      (await ownerChat(ctx, channelId, room)) &&
      (await signedInOwnerPost(userId, channelId, source.stamp.messageId)) &&
      (await hasOwnedBotAudience({ userId, teamId }, sessionId)) &&
      (await sourceIsLive(ctx, source.stamp, live))
    )
  } catch {
    return false
  }
}

/** The agent supplies neither the notebook id nor the audience. A session can
 * answer several rooms, so a valid turn key alone is insufficient. */
export async function turnGrant(
  ctx: PreviewToolContext,
  current: Live = live,
): Promise<Grant | undefined> {
  const turn = await activeSource(ctx)

  if (!turn) return
  const { active, stamp, turnKey, turnOrigin } = turn
  const { userId, teamId, sessionId } = ctx
  const { channelId, messageId, streamId } = stamp

  if (!(await memoryAllowed(userId, teamId, sessionId))) return
  const identity = { userId, teamId }
  const source = { sessionId: channelId ?? sessionId, messageId, turnKey, streamId }
  // Query the live run last. Team and external-link reads can outlive
  // a cancellation or a replacement stream.
  const verified = async (grant: Grant): Promise<Grant | undefined> => {
    if (!(await sourceIsLive(ctx, stamp, current))) return

    return { ...grant, source }
  }

  if (!channelId) {
    if (turnOrigin !== 'user' || active.ownerRequestId !== messageId) return
  } else {
    if (turnOrigin !== 'trigger') return
    const room = await agentConversations().findOne({
      sessionId: channelId,
      teamId,
      kind: 'channel',
    })

    if (
      !room ||
      !room.agentSessionIds?.includes(sessionId) ||
      room.archivedAt ||
      room.external ||
      room.guestAgentIds?.length
    )
      return
    if (!isBotChat(room)) {
      const grant = await humanGrant(identity, channelId)

      return grant?.scope === 'channel' ? verified({ ...grant, canWrite: false }) : undefined
    }
    // An owner DM runs as a trigger too. Require the exact signed-in post
    // carried by that wake, rather than an arbitrary recent message.
    if (
      !(await ownerChat(ctx, channelId, room)) ||
      !(await memoryAllowed(userId, teamId, channelId))
    )
      return
    if (!(await signedInOwnerPost(userId, channelId, messageId))) return
  }
  const grant = await humanGrant(identity, sessionId)

  return grant?.scope === 'bot' ? verified(grant) : undefined
}
