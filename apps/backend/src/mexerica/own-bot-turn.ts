// Whether a turn is its owner talking to their own Bot, and nothing else: the message they typed in
// the Bot's conversation, or their post in the one private chat they have with it. The person's own
// connections (calendar, Otto, Calendly, personal Linear) answer only there. Every fact is what the
// server recorded, read again on each call; what cannot be proved is not the owner.
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { liveChannels } from '@/lib/agent/live-channels'
import { activeRunForSession } from '@/lib/agent/run-admission'

import { authorizedTurn, typedByPerson } from './device-apps/live-turn'
import { externalLinks, internal } from './internal-audience'
import { oneToOneChat } from './one-to-one-chat'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const botOf = ({ sessionId, teamId, userId }: PreviewToolContext) =>
  agentConversations().findOne({ sessionId, teamId, userId })

/** The owner's own typed message, still alone in the turn it started. */
export async function typedToBot(ctx: PreviewToolContext): Promise<boolean> {
  const turn = await authorizedTurn(ctx)

  if (!turn) return false
  const active = (await botOf(ctx))?.claudeCodePreviewContext

  return active?.activeTurnKey === turn.turnKey && active.ownerRequestId === turn.messageId
}

/**
 * Every post the turn was given, and every one that arrived since, is the owner's, sent from the app
 * they are signed in to. The Bot's own answers say nothing. A post of an automation, of another Bot
 * or sent with a token makes the turn more than the owner's request.
 */
async function onlyOwnerPosts(
  bot: AgentConversation,
  chat: string,
  from: number,
  woke: string,
): Promise<boolean> {
  const posts = await agentMessages()
    .find(
      { sessionId: chat, index: { $gte: from } },
      { projection: { messageId: 1, signedInPostId: 1, metadata: 1 } },
    )
    .toArray()
  const others = posts.filter(({ metadata }) => {
    const sender = metadata?.sender

    return !(sender?.type === 'agent' && sender.id === bot.sessionId)
  })

  return (
    others.some(({ messageId }) => messageId === woke) &&
    others.every(
      ({ messageId, signedInPostId, metadata }) =>
        messageId !== undefined &&
        signedInPostId === messageId &&
        typedByPerson(metadata, bot.userId),
    )
  )
}

/** The owner's post in their one private chat with this Bot woke this very turn. */
export async function postedInOwnChat(ctx: PreviewToolContext): Promise<boolean> {
  if (
    ctx.turnOrigin !== 'trigger' ||
    ctx.callerTurnOrigin !== 'trigger' ||
    !ctx.turnKey ||
    ctx.callerTurnKey !== ctx.turnKey ||
    ctx.slackThread
  )
    return false
  const bot = await botOf(ctx)
  const active = bot?.claudeCodePreviewContext
  const source = active?.notebookSource
  const chatId = source?.channelId
  const ask = bot?.mexericaChromeAsks?.findLast(({ turnKey }) => turnKey === ctx.turnKey)
  const [opened, ...more] = ask?.chats ?? []

  if (
    !bot ||
    !source ||
    !chatId ||
    active.activeTurnKey !== ctx.turnKey ||
    active.activeTurnOrigin !== 'trigger' ||
    active.activeScheduledTriggerId ||
    active.unsignedText ||
    ask?.others ||
    opened?.id !== chatId ||
    opened.began !== undefined ||
    more.length > 0
  )
    return false
  const [chat, own, links, run] = await Promise.all([
    agentConversations().findOne({ sessionId: chatId, teamId: ctx.teamId, userId: ctx.userId }),
    oneToOneChat(bot.sessionId, ctx.userId),
    externalLinks([bot.sessionId, chatId]),
    activeRunForSession(ctx.userId, bot.sessionId),
  ])

  if (
    !chat ||
    own !== chatId ||
    !isBotChat(chat) ||
    !internal(chat, ctx.teamId, links) ||
    !internal(bot, ctx.teamId, links) ||
    run?.actorUserId !== ctx.userId ||
    run.streamId !== source.streamId
  )
    return false
  const channels = await liveChannels(ctx.userId, run)

  return (
    channels?.length === 1 &&
    channels[0] === chatId &&
    (await onlyOwnerPosts(bot, chatId, opened.from, source.messageId))
  )
}
