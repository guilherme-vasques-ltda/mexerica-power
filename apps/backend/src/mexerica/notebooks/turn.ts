// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { memoryAllowed } from '@/mexerica/memory-control/settings'

import { humanGrant } from './access'

import type { Grant } from './access'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

async function live(userId: string, sessionId: string) {
  const run = await activeRunForSession(userId, sessionId)

  if (!run || run.actorUserId !== userId) return

  return { streamId: run.streamId, channels: await liveChannels(userId, run) }
}
export type Live = typeof live

/** The agent supplies neither the notebook id nor the audience. A session can
 * answer several rooms, so a valid turn key alone is insufficient. */
export async function turnGrant(
  ctx: PreviewToolContext,
  current: Live = live,
): Promise<Grant | undefined> {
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
        public: 1,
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
    bot.public ||
    bot.parentSessionId ||
    bot.webhookId ||
    bot.delegation
  )
    return

  const { channelId, messageId, streamId } = stamp

  if (!(await memoryAllowed(userId, teamId, sessionId))) return
  const identity = { userId, teamId }
  const source = { sessionId: channelId ?? sessionId, messageId, turnKey, streamId }
  // Query the live run last. Team and external-link reads can outlive
  // a cancellation or a replacement stream.
  const verified = async (grant: Grant): Promise<Grant | undefined> => {
    const run = await current(userId, sessionId)

    if (
      !run?.channels ||
      streamId !== run.streamId ||
      run.channels.length > 1 ||
      run.channels[0] !== channelId
    )
      return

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
      room.userId !== userId ||
      room.generalAccess !== 'none' ||
      !internal(room, teamId, await externalLinks([channelId])) ||
      (await ownerBotChat(sessionId, userId)) !== channelId ||
      !(await memoryAllowed(userId, teamId, channelId))
    )
      return
    const post = await agentMessages().findOne(
      {
        sessionId: channelId,
        userId,
        messageId,
        signedInPostId: messageId,
        role: 'user',
        'metadata.sender.type': 'user',
        'metadata.sender.id': userId,
        'metadata.source': 'nuphos',
        'metadata.cliTokenId': { $exists: false },
        'metadata.unattested': { $exists: false },
      },
      { projection: { _id: 1 } },
    )

    if (!post) return
  }
  const grant = await humanGrant(identity, sessionId)

  return grant?.scope === 'bot' ? verified(grant) : undefined
}
