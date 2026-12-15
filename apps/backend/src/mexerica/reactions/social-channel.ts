// A person's one-to-one chat with their bot (Bots in the app): a social post there gets the
// bot's reaction instead of waking it, under the same rules as in the bot's own conversation.
import { MongoError } from 'mongodb'

import { isBotChat } from '@/lib/agent/db/archive'
import { MAX_REMINDERS } from '@/lib/agent/channel-unanswered'
import { isChannel } from '@/lib/agent/db/channels'
import {
  isPersonMessage,
  MAX_REACTION_EMOJI,
  MAX_REACTIONS,
} from '@/lib/agent/db/message-reactions'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'

import { noteIndex, reactToNote, withLive } from './social'
import { socialReaction } from './social-phrases'

import type { ReactArgs, SocialDeps } from './social'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db'
import type { ReactionResult } from '@/lib/agent/db/message-reactions'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { ClientSession } from 'mongodb'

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
 * The bot's reaction on the post and its read and reminded places up to the post, in one
 * transaction: once the reaction shows, nothing wakes the bot for the post, and a write that
 * fails leaves neither, so the bot wakes as before.
 */
export async function readAndReact(index: number, args: ReactArgs): Promise<ReactionResult> {
  const filter = { sessionId: args.sessionId, userId: args.ownerUserId, messageId: args.messageId }
  const mine = { emoji: args.emoji, 'by.id': args.actor.id }
  let result: ReactionResult = { ok: false, reason: 'not_found' }

  try {
    await withTransaction(async (session) => {
      const message = await agentMessages().findOne(filter, { session })
      const reactions = message?.reactions ?? []
      const there = reactions.some((r) => r.emoji === args.emoji && r.by.id === args.actor.id)
      const refused = refusal(message, args.emoji, there)

      result = refused ?? { ok: true, changed: !there }
      if (refused) return
      const reminded = `agentReminders.${args.actor.id}`

      await agentConversations().updateOne(
        { sessionId: args.sessionId },
        { $max: { [`agentReadIndex.${args.actor.id}`]: index } },
        { session },
      )
      // The post is answered: spent reminders keep the bot from being woken for it again.
      await agentConversations().updateOne(
        { sessionId: args.sessionId, [`${reminded}.index`]: { $not: { $gt: index } } },
        { $set: { [reminded]: { index, count: MAX_REMINDERS } } },
        { session },
      )
      if (!there) {
        const reaction = { emoji: args.emoji, by: args.actor, at: new Date() }

        await agentMessages().updateOne(
          { ...filter, reactions: { $not: { $elemMatch: mine } } },
          { $push: { reactions: reaction } },
          { session },
        )
        await touchTranscript(args.sessionId, session)
      }
    })
  } catch (error) {
    if (!unknownCommit(error) || !(await landed(index, args))) throw error

    return { ok: true, changed: true }
  }

  return result
}

const unknownCommit = (error: unknown) =>
  error instanceof MongoError && error.hasErrorLabel('UnknownTransactionCommitResult')

/** Whether a write whose commit went unanswered landed: the exact reaction and the places. */
export async function landed(index: number, args: ReactArgs) {
  const [reaction, places] = await Promise.all([
    agentMessages().findOne(
      {
        sessionId: args.sessionId,
        userId: args.ownerUserId,
        messageId: args.messageId,
        reactions: { $elemMatch: { emoji: args.emoji, 'by.id': args.actor.id } },
      },
      { projection: { _id: 1 } },
    ),
    agentConversations().findOne(
      {
        sessionId: args.sessionId,
        [`agentReadIndex.${args.actor.id}`]: { $gte: index },
        [`agentReminders.${args.actor.id}.index`]: { $gte: index },
      },
      { projection: { _id: 1 } },
    ),
  ])

  return reaction !== null && places !== null
}

/** Why the bot may not add the emoji to the message, as the reaction's own write says; null if it may. */
function refusal(message: AgentMessage | null, emoji: string, there: boolean) {
  const reactions = message?.reactions ?? []
  const emojis = new Set(reactions.map((r) => r.emoji))

  if (!message) return { ok: false, reason: 'not_found' } as const
  if (!isPersonMessage(message)) return { ok: false, reason: 'not_a_person' } as const
  if (
    !there &&
    (reactions.length >= MAX_REACTIONS || (!emojis.has(emoji) && emojis.size >= MAX_REACTION_EMOJI))
  )
    return { ok: false, reason: 'too_many' } as const

  return null
}

/** As the reaction's own write does, so open views refetch: the first move keeps the old time. */
async function touchTranscript(sessionId: string, session: ClientSession) {
  const now = new Date()
  const was = await agentConversations().findOne(
    { sessionId },
    { projection: { transcriptUpdatedAt: 1, transcriptWrittenAt: 1 }, session },
  )

  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        transcriptUpdatedAt: now,
        ...(was?.transcriptUpdatedAt && !was.transcriptWrittenAt
          ? { transcriptWrittenAt: was.transcriptUpdatedAt }
          : {}),
      },
    },
    { session },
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
  // Bot chips say who answers, so the router decides (MEP-792).
  !post.metadata.botMentions?.length &&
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
  const write = given?.readAndReact ?? readAndReact

  return reactToNote(
    { sessionId: channel.sessionId, ownerUserId: channel.userId },
    { sessionId: bot.sessionId, ownerUserId: bot.userId, name: bot.title || BRAND_NAME },
    { id: post.id, text: post.text, actorUserId: channel.userId },
    (before) =>
      before.metadata?.sender.type === 'agent' && before.metadata.sender.id === bot.sessionId,
    given,
    (args) => write(index, args),
  )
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
