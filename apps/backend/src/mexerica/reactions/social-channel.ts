// A person's one-to-one chat with their bot (Bots in the app): a social post there gets the
// bot's reaction instead of waking it, under the same rules as in the bot's own conversation.
import { isBotChat } from '@/lib/agent/db/archive'
import { isChannel } from '@/lib/agent/db/channels'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'

import { noteIndex, reactToNote, withLive } from './social'
import { socialReaction } from './social-phrases'

import type { Places, SocialDeps } from './social'
import type { AgentConversation } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

/**
 * The note's index when the bot has read everything posted before it, so marking the note
 * read skips nothing; null otherwise. A bot never woken in the chat has read nothing yet.
 */
export async function caughtUp(channel: AgentConversation, botId: string, noteId: string) {
  const place = { sessionId: channel.sessionId, ownerUserId: channel.userId }
  const read = channel.agentReadIndex?.[botId] ?? -1
  const index = await noteIndex(place, noteId)

  if (index === undefined) return null
  const unread = await agentMessages().findOne(
    {
      sessionId: channel.sessionId,
      userId: channel.userId,
      index: { $gt: read, $lt: index },
      'metadata.sender.id': { $ne: botId },
      'metadata.requestId': { $exists: false },
    },
    { projection: { _id: 1 } },
  )

  return unread ? null : index
}

/**
 * Read and answered: a reconnect does not wake the bot for the post, nor does the reminder of
 * a turn still running when it came.
 */
export async function answered(channelId: string, botId: string, index: number) {
  await agentConversations().updateOne(
    { sessionId: channelId },
    { $max: { [`agentReadIndex.${botId}`]: index, [`agentRemindedIndex.${botId}`]: index } },
  )
}

/** Puts the places back for a reaction that did not land, unless something moved them since. */
export async function unanswered(channelId: string, botId: string, index: number, before: Places) {
  for (const [field, value] of [
    [`agentReadIndex.${botId}`, before.read],
    [`agentRemindedIndex.${botId}`, before.reminded],
  ] as const)
    await agentConversations().updateOne(
      { sessionId: channelId, [field]: index },
      value === undefined ? { $unset: { [field]: '' } } : { $set: { [field]: value } },
    )
}

export type ChannelPost = {
  id: string
  text: string
  metadata: MessageMetadata
  files?: object[]
  signedIn?: boolean
}

/** A person's chat with one bot: a channel of theirs with that bot only and no one else. */
function oneToOneBot(channel: AgentConversation): string | null {
  const [bot] = channel.agentSessionIds ?? []

  return bot && isChannel(channel) && !channel.external && isBotChat(channel) ? bot : null
}

/** A social post typed in the app by the chat's own person: nothing attached, quoted or mentioned. */
const plainNote = (channel: AgentConversation, post: ChannelPost) =>
  post.signedIn === true &&
  post.metadata.source === 'nuphos' &&
  post.metadata.sender.type === 'user' &&
  post.metadata.sender.id === channel.userId &&
  !post.metadata.replyTo &&
  !post.metadata.mentions?.length &&
  !post.files?.length &&
  socialReaction(post.text) !== null

/** The chat's bot, when it can still answer there: its owner's, live, on the team, nothing open. */
async function activeBot(
  channel: AgentConversation & { teamId: string },
  botId: string,
  given?: SocialDeps,
) {
  const deps = withLive(given)
  const bot = await deps.conversation(botId)

  if (
    !bot ||
    bot.archivedAt ||
    bot.teamId !== channel.teamId ||
    bot.userId !== channel.userId ||
    isChannel(bot) ||
    bot.inputRequests?.length
  )
    return null

  return (await deps.onTeam(bot.userId, channel.teamId)) ? bot : null
}

/**
 * In a person's one-to-one chat with a bot: the bot reacts to their social post instead of
 * being woken, true when it did.
 */
export async function reactInChannelInstead(
  channel: AgentConversation & { teamId: string },
  post: ChannelPost,
  given?: SocialDeps,
): Promise<boolean> {
  const botId = oneToOneBot(channel)

  if (!botId || !plainNote(channel, post) || channel.inputRequests?.length) return false
  const bot = await activeBot(channel, botId, given)

  if (!bot) return false
  const index = await (given?.caughtUp ?? caughtUp)(channel, bot.sessionId, post.id)

  if (index === null) return false
  const before = {
    read: channel.agentReadIndex?.[bot.sessionId],
    reminded: channel.agentRemindedIndex?.[bot.sessionId],
  }
  const undo = () =>
    (given?.unmarkRead ?? unanswered)(channel.sessionId, bot.sessionId, index, before)

  // Read first: once the reaction shows, nothing may wake the bot for the post.
  await (given?.markRead ?? answered)(channel.sessionId, bot.sessionId, index)
  const reacted = await reactToNote(
    { sessionId: channel.sessionId, ownerUserId: channel.userId },
    { sessionId: bot.sessionId, ownerUserId: bot.userId, name: bot.title || BRAND_NAME },
    { id: post.id, text: post.text, actorUserId: channel.userId },
    (before) =>
      before.metadata?.sender.type === 'agent' && before.metadata.sender.id === bot.sessionId,
    given,
  ).catch(async (error: unknown) => {
    await undo()
    throw error
  })

  if (!reacted) await undo()

  return reacted
}

/** reactInChannelInstead for the channel's post path: a failure wakes the bot as before. */
export function reactedInChannel(
  channel: AgentConversation & { teamId: string },
  post: ChannelPost,
): Promise<boolean> {
  return reactInChannelInstead(channel, post).catch((error: unknown) => {
    logError('mexerica.social_reaction.failed', error, { session_id: channel.sessionId })

    return false
  })
}
