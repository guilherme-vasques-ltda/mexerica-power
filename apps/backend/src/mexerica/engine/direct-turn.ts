import { generalAccessOf } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { signedInOwnerPost } from '@/mexerica/notebooks/post'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'

import { authorizedBot } from './turn-check'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ChatGrant } from './actions'

export type OwnTurn = 'direct' | 'chat'

/** The owner's own turn with their private Bot: typed to it directly, or in their 1:1 chat. */
export async function ownTurn(
  ctx: PreviewToolContext,
  grant: ChatGrant,
): Promise<OwnTurn | undefined> {
  const [channel, ...others] = grant.channels
  const origin = channel === undefined ? 'user' : 'trigger'

  if (
    ctx.bergaRole !== 'specialist' ||
    (ctx.conversationOwnerUserId ?? ctx.userId) !== ctx.userId ||
    ctx.turnOrigin !== origin ||
    ctx.callerTurnOrigin !== origin ||
    (channel === undefined && ctx.turnHuman !== true) ||
    ctx.callerTurnKey !== grant.turn ||
    ctx.turnKey !== grant.turn ||
    ctx.slackThread ||
    others.length > 0
  )
    return

  try {
    const bot = await authorizedBot(ctx, grant)
    const turn = bot?.claudeCodePreviewContext
    const source = turn?.notebookSource

    if (
      !bot ||
      bot.parentSessionId ||
      bot.delegation ||
      bot.group ||
      bot.external ||
      bot.public ||
      bot.participantIds?.some((id) => id !== ctx.userId) ||
      generalAccessOf(bot) !== 'none' ||
      turn?.activeTurnOrigin !== origin ||
      turn.activeScheduledTriggerId ||
      !source?.messageId ||
      source.channelId !== channel
    )
      return
    const asked =
      channel === undefined
        ? turn.activeTurnHuman === true &&
          turn.ownerRequestId === ctx.ownerRequestId &&
          source.messageId === ctx.ownerRequestId
        : await ownChatPost(ctx, channel, source.messageId)

    if (!asked) return
    const [run, links] = await Promise.all([
      activeRunForSession(ctx.userId, ctx.sessionId),
      externalLinks([ctx.sessionId]),
    ])

    if (
      run?.actorUserId !== ctx.userId ||
      run.streamId !== source.streamId ||
      !internal(bot, ctx.teamId, links)
    )
      return
    const live = await liveChannels(ctx.userId, run)

    if (live?.length !== grant.channels.length || live[0] !== channel) return

    return channel === undefined ? 'direct' : 'chat'
  } catch {
    return
  }
}

async function ownChatPost(
  { userId, teamId, sessionId }: PreviewToolContext,
  channel: string,
  messageId: string,
) {
  if ((await oneToOneChat(sessionId, userId)) !== channel) return false
  const room = await agentConversations().findOne({ sessionId: channel, userId, teamId })

  return (
    room !== null &&
    isBotChat(room) &&
    internal(room, teamId, await externalLinks([channel])) &&
    (await signedInOwnerPost(userId, channel, messageId))
  )
}
