// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { guardBotJoin } from '@/mexerica/plugins/private-bots'
import { keepChatPrivate } from '@/mexerica/plugins/private-history'
import { discardedGroupBotPosts, groupBotPauseField } from '@/mexerica/group-bot-pause/state'
import { refuseProjectBot } from '@/mexerica/projects/bot-marker'
import {
  guardReservedJoin,
  reservedGroup,
  reservedJoinTerms,
} from '@/mexerica/reserved-bots/groups'
import { assertPublicBotsAllowed } from '@/mexerica/public-bots'

import { isBotChat, withdrawQuestionsAbout } from './archive'
import { pushArchiveLog } from './archive-log'
import { closeGuestSpan, ownerAbsent } from './bot-guests'
import { notebookMemberKey } from './participants'
import { agentConversations } from './shared'

import type { AgentConversation } from './shared'

/** A chat holds people and Bots: a Task speaks through the Bot above it. */
export async function assertBot(agentSessionId: string) {
  const bot = await agentConversations().findOne(
    { sessionId: agentSessionId, kind: { $ne: 'channel' }, avatar: { $exists: true } },
    { projection: { userId: 1 } },
  )

  if (!bot) throw new AppError(409, 'not_a_bot', 'Only a Bot can be in a chat, not a Task')

  return bot.userId
}

/**
 * Adding a session leaves it as it was, and only a Bot is added. Never to a
 * Slack channel's record (#3702): its one Bot is set by its owner's choice alone.
 */
/**
 * Brings a Bot into a chat; `addedBy` someone not its owner makes it a guest there. A Bot already
 * in stays what it is, except that its owner adding it ends its being a guest (MEP-207).
 */
export async function addChannelAgent(
  channelId: string,
  agentSessionId: string,
  addedBy?: string,
): Promise<AgentConversation | null> {
  const ownerId = await assertBot(agentSessionId)

  // Mexerica (MEP-1974): what is said with a project's Bot stays in its project.
  await refuseProjectBot('share', agentSessionId)
  const guest = addedBy !== undefined && addedBy !== ownerId

  // Mexerica: a Bot that read plugin data stays with its owner (MEP-600).
  await guardBotJoin(channelId, agentSessionId, guest)
  // Mexerica (MEP-1574): a reserved Bot shares no chat with another Bot.
  await guardReservedJoin(channelId, agentSessionId)
  const { where, whereNew, mark } = await reservedJoinTerms(agentSessionId)
  const base = { sessionId: channelId, kind: 'channel' as const, external: { $exists: false } }
  let entered: AgentConversation | null

  if (guest) {
    // Joining opens the span its owner may read.
    entered =
      (await agentConversations().findOneAndUpdate(
        { ...base, ...whereNew },
        {
          $addToSet: { agentSessionIds: agentSessionId, guestAgentIds: agentSessionId },
          $push: { guestSpans: { agentSessionId, from: new Date() } },
          ...mark,
        },
        { returnDocument: 'after' },
      )) ?? (await agentConversations().findOne({ ...base, agentSessionIds: agentSessionId }))
  } else {
    await closeGuestSpan(channelId, agentSessionId)
    entered = await agentConversations().findOneAndUpdate(
      { ...base, ...where },
      {
        $addToSet: { agentSessionIds: agentSessionId },
        $pull: { guestAgentIds: agentSessionId },
        ...mark,
      },
      { returnDocument: 'after' },
    )
  }

  // Refused by the terms of the write itself, not for want of a chat: another entry got there first.
  if (!entered && (await agentConversations().countDocuments(base, { limit: 1 })) > 0)
    throw reservedGroup()

  return entered
}

export async function removeChannelAgent(
  channelId: string,
  agentSessionId: string,
): Promise<AgentConversation | null> {
  // Mexerica: what a Bot that read plugin data said stays with its owner (MEP-1968).
  await keepChatPrivate(channelId, agentSessionId)
  await closeGuestSpan(channelId, agentSessionId)

  return await agentConversations().findOneAndUpdate(
    { sessionId: channelId, kind: 'channel', agentSessionIds: agentSessionId },
    {
      $pull: { agentSessionIds: agentSessionId, guestAgentIds: agentSessionId },
      $inc: { [`notebookEpochs.${notebookMemberKey('bot', agentSessionId)}`]: 1 },
      $unset: { [groupBotPauseField(agentSessionId)]: '' },
      ...(await discardedGroupBotPosts(channelId, agentSessionId)),
    },
    { returnDocument: 'after' },
  )
}

/**
 * Only its owner changes whether a Bot is public; false when it is not their Bot.
 * Made private, it leaves the group chats teammates brought it into without its
 * owner, and returns them so the caller can tell a running turn. Their direct
 * chats keep it, silent there. Its owner can still read what was posted in
 * either while it was there.
 */
export async function setBotPublic(
  sessionId: string,
  userId: string,
  teamId: string,
  value: boolean,
) {
  assertPublicBotsAllowed(value)
  if (value) await refuseProjectBot('share', sessionId)
  const result = await agentConversations().updateOne(
    { sessionId, userId, teamId, kind: { $ne: 'channel' }, avatar: { $exists: true } },
    value ? { $set: { public: true } } : { $unset: { public: '' } },
  )

  if (!result.matchedCount) return false
  const left: AgentConversation[] = []

  if (!value) {
    const chats = await agentConversations()
      .find({
        teamId,
        kind: 'channel',
        group: true,
        agentSessionIds: sessionId,
        guestAgentIds: sessionId,
      })
      .toArray()

    for (const chat of chats.filter((one) => ownerAbsent(one, userId))) {
      await leaveChat(chat, sessionId)
      left.push(chat)
    }
  }

  return left
}

/** Takes an agent out of one chat it is in. */
async function leaveChat(chat: AgentConversation, agentSessionId: string) {
  // Mexerica: as in `removeChannelAgent` (MEP-1968).
  await keepChatPrivate(chat.sessionId, agentSessionId)
  await closeGuestSpan(chat.sessionId, agentSessionId)
  await agentConversations().updateOne(
    { sessionId: chat.sessionId },
    {
      $pull: { agentSessionIds: agentSessionId, guestAgentIds: agentSessionId },
      $inc: { [`notebookEpochs.${notebookMemberKey('bot', agentSessionId)}`]: 1 },
      // A lead that left leads no more.
      $unset: {
        [groupBotPauseField(agentSessionId)]: '',
        ...(chat.leadAgentSessionId === agentSessionId ? { leadAgentSessionId: '' } : {}),
      },
      ...(await discardedGroupBotPosts(chat.sessionId, agentSessionId)),
    },
  )
}

/** Who speaks in a chat for this agent: itself as a Bot, else the Bot above it, the same owner's. */
export async function speakingBot(self: AgentConversation): Promise<AgentConversation> {
  const above = self.parentSessionId
    ? await agentConversations().findOne({ sessionId: self.parentSessionId })
    : null
  const bot = self.avatar ? self : above

  if (!bot?.avatar || bot.userId !== self.userId || bot.kind === 'channel')
    throw new Error('Only a Bot can be in a chat, and no Bot is above this Task to join for it.')

  return bot
}

/**
 * A Bot made a Task again leaves every group chat. Its 1:1 chats are archived
 * with it still in them, so making it a Bot again brings back the latest.
 */
export async function leaveChats(agentSessionId: string, userId: string) {
  const chats = await agentConversations()
    .find({ kind: 'channel', agentSessionIds: agentSessionId })
    .toArray()
  const own = chats.filter(isBotChat).map((chat) => chat.sessionId)

  await agentConversations().updateMany(
    { sessionId: { $in: own }, archivedAt: { $exists: false } },
    {
      $set: { archivedAt: new Date() },
      $push: pushArchiveLog(true, { source: 'bot_left', userId }, agentSessionId),
    },
  )
  for (const chat of chats.filter(isBotChat))
    await withdrawQuestionsAbout(chat.userId, [chat.sessionId])
  for (const chat of chats.filter((one) => !own.includes(one.sessionId)))
    await leaveChat(chat, agentSessionId)
}
