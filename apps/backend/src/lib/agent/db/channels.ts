// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { botContextOnly } from '@/mexerica/channel-mentions'
import { groupBotPause } from '@/mexerica/group-bot-pause/state'
import { postedCommands } from '@/mexerica/bot-packages/chat-commands'
import { CONFIRMATION_DEADLINE_ID_PATTERN } from '@/mexerica/workflows/confirmation/model'

import { resolveConversationAccessList } from '../devices/conversation-computer'
import { parseMessageMetadata } from '../message-metadata'
import { fenceUntrusted } from '../untrusted-content'

import { canReply, readableConversationScope } from './access'
import { chatName } from './archive'
import { guestHiddenPosts, guestOf, ownRead, readableQuotes, UNAVAILABLE_QUOTE } from './bot-guests'
import { fromOwner, readNote } from './channel-notes'
import { markChannelRead } from './channel-cursor'
import { agentConversations, agentMessages } from './shared'

import type { ChannelFields } from './channel-fields'
import type { AgentConversation } from './shared'
import type { MessageMetadata } from '../message-metadata'

export { chatName }
export type { ChannelFields, GuestSpan } from './channel-fields'

export function isChannel(conversation: ChannelFields | null | undefined): boolean {
  return conversation?.kind === 'channel'
}

/** A channel has no agent of its own, so no turn ever runs in one. */
export function assertNotChannel(conversation: ChannelFields | null | undefined) {
  if (isChannel(conversation))
    throw new AppError(409, 'channel_conversation', 'A channel has no agent of its own to run')
}

export { addChannelAgent, removeChannelAgent } from './bot-membership'

/** Only a Bot's owner can bring it into a channel of this team. */
export async function ownsChannelAgent(agentSessionId: string, userId: string, teamId: string) {
  const agent = await agentConversations().findOne({ sessionId: agentSessionId })

  if (!agent || agent.teamId !== teamId || isChannel(agent))
    throw new AppError(404, 'not_found', 'Agent conversation not found')

  return agent.userId === userId
}

/** A stored chat post's words. */
export function postText(parts: readonly unknown[] | undefined): string {
  return (parts ?? [])
    .flatMap((part) => {
      const { type, text } = part as { type?: unknown; text?: unknown }

      return type === 'text' && typeof text === 'string' ? [text] : []
    })
    .join('\n')
}

/** The upload groups a stored chat post carries. */
function channelUploadIds(parts: readonly unknown[] | undefined): string[] {
  return (parts ?? []).flatMap((part) => {
    const { type, groupId } = part as { type?: unknown; groupId?: unknown }

    return (type === 'transfer-upload' || type === 'transfer-download') &&
      typeof groupId === 'string'
      ? [groupId]
      : []
  })
}

// A turn's worth of reading. An agent new to the channel starts at its latest page.
export const READ_PAGE = 50

/**
 * What the agent has not read yet, oldest first, and moves its cursor past it.
 * `peek` leaves the cursor for the caller to move to `upTo`, the last post, once
 * the posts are delivered.
 */
export async function readChannelMessages(
  channel: Pick<
    AgentConversation,
    | 'sessionId'
    | 'teamId'
    | 'userId'
    | 'messageCount'
    | 'agentReadIndex'
    | 'agentSessionIds'
    | 'instructions'
    | 'leadAgentSessionId'
    | 'groupBotPauses'
    | 'kind'
    | 'group'
    | 'participantIds'
    | 'guestAgentIds'
  >,
  agentSessionId: string,
  /** The reading agent's owner, whose posts carry `fromOwner`. */
  ownerId: string,
  peek = false,
  /** Reads the posts before `before` (default: the newest) regardless of the cursor, and leaves it. */
  history?: { before?: number; limit?: number },
  asGuest = false,
  onQuestionStart?: (ids: string[]) => void,
) {
  const pause = groupBotPause(channel, agentSessionId)
  const before = pause?.paused?.from ?? channel.messageCount
  const after = Math.max(
    (pause?.skipBefore ?? 0) - 1,
    channel.agentReadIndex?.[agentSessionId] ?? before - READ_PAGE - 1,
  )
  const size = history?.limit ?? READ_PAGE
  const hidden = await guestHiddenPosts(channel.sessionId, agentSessionId, ownerId)
  const base = {
    $nor: [
      ...(hidden ?? []),
      { messageId: CONFIRMATION_DEADLINE_ID_PATTERN, 'metadata.sender.type': 'system' },
    ],
    sessionId: channel.sessionId,
    userId: channel.userId,
    // Nor is an answer to a question card: the agent that asked was given it as it was given.
    'metadata.requestId': { $exists: false },
  }
  const found = history
    ? await agentMessages()
        .find({
          ...base,
          index: {
            $lt: pause?.paused
              ? Math.min(history.before ?? before, before)
              : (history.before ?? before),
          },
        })
        .sort({ index: -1 })
        .limit(size + 1)
        .toArray()
    : await agentMessages()
        .find({
          ...base,
          index: { $gt: after, ...(pause?.paused ? { $lt: before } : {}) },
          // Its own posts are not news to it, and must not push others' off the page.
          // What a Task wrote in its name is, since it did not write that itself.
          $or: [
            { 'metadata.sender.id': { $ne: agentSessionId } },
            {
              $nor: [
                { 'metadata.sourceSessionId': agentSessionId },
                { 'metadata.sourceSessionId': { $exists: false } },
              ],
            },
          ],
        })
        .sort({ index: 1 })
        .limit(size + 1)
        .toArray()
  const [docs, shut] = await ownRead(channel, agentSessionId, ownerId, asGuest, found, !!history)
  const page = history ? docs.slice(-size) : docs.slice(0, size)
  // A quote is the post it answers: a guest gets it only where it may read that post (MEP-207).
  const replyIds = page.flatMap((doc) => parseMessageMetadata(doc.metadata)?.replyTo?.id ?? [])
  const quotable = hidden && (await readableQuotes(channel, replyIds, hidden))
  // A teammate's direct chat with this Bot, even once others join: their posts ask it for work (#5683).
  const requester = guestOf(channel, agentSessionId) && !channel.group ? channel.userId : undefined
  const last = page.at(-1)

  if (last && !peek && !history)
    await markChannelRead(channel.sessionId, agentSessionId, last.index)

  // Mexerica (MEP-1935): the owner's new posts that are commands of this Bot's package.
  const { teamId } = channel
  const commands =
    history || !teamId
      ? new Map<number, string>()
      : await postedCommands(
          { botId: agentSessionId, teamId, ownerId },
          page.flatMap((doc) => {
            const metadata = parseMessageMetadata(doc.metadata)

            return metadata && fromOwner(metadata, ownerId)
              ? [{ index: doc.index, text: postText(doc.parts) }]
              : []
          }),
        )

  return {
    messages: page.map((doc) => {
      const metadata = parseMessageMetadata(doc.metadata)
      const uploads = channelUploadIds(doc.parts)

      const contextOnly =
        (metadata && botContextOnly(metadata, agentSessionId)) ||
        doc.index < (pause?.skipBefore ?? 0)

      if (!contextOnly && metadata?.startsQuestionChain)
        onQuestionStart?.(metadata.startsQuestionChain)

      return {
        index: doc.index,
        ...(contextOnly ? { contextOnly: true as const } : {}),
        // What message_react names the post by.
        messageId: doc.messageId,
        sender: metadata
          ? {
              type: metadata.sender.type,
              id: metadata.sender.id,
              name: metadata.sender.displayName,
              ...(fromOwner(metadata, ownerId)
                ? { fromOwner: true }
                : requester && fromOwner(metadata, requester)
                  ? { fromRequester: true }
                  : {}),
            }
          : null,
        sentAt: metadata?.sentAt ?? null,
        // Members' words, fenced so nothing in them can pose as an instruction.
        text: fenceUntrusted('channel-message', postText(doc.parts), '').trimEnd(),
        ...(commands.has(doc.index) ? { packageCommand: commands.get(doc.index) } : {}),
        // The earlier post it answers, fenced the same way.
        ...(metadata?.replyTo
          ? {
              replyTo: fenceUntrusted(
                'channel-message',
                quotable && !quotable.has(metadata.replyTo.id ?? '')
                  ? UNAVAILABLE_QUOTE
                  : `${metadata.replyTo.authorName}: ${metadata.replyTo.text}`,
                '',
              ).trimEnd(),
            }
          : {}),
        // Files posted with it, placed on the reader's runtime by channel_read.
        ...(uploads.length > 0 ? { uploads } : {}),
      }
    }),
    // History has no place to move to: the next `before` is the first message's index.
    ...(history ? {} : { upTo: last?.index }),
    // For history, whether older posts remain.
    more: docs.length > size,
    ...(channel.instructions && !shut
      ? { sharedInstructions: fenceUntrusted('channel-setup', channel.instructions, '') }
      : {}),
    ...(channel.leadAgentSessionId && channel.agentSessionIds?.includes(channel.leadAgentSessionId)
      ? { leadAgentSessionId: channel.leadAgentSessionId }
      : {}),
    note: readNote(channel),
  }
}

/**
 * Where the viewer was @mentioned or invited and has not posted since (nor, for a
 * mention in a channel, read up to the latest activity), the newest first.
 * Not where they cannot reply now: they could never post to clear it.
 */
export async function listChannelMentions(teamId: string, viewerId: string) {
  const mentioning = await agentConversations()
    .find(
      readableConversationScope({ [`mentions.${viewerId}`]: { $exists: true } }, viewerId, teamId),
    )
    .toArray()
  const access = await resolveConversationAccessList(mentioning, viewerId)
  const channels = mentioning.filter((_, index) => canReply(access[index] ?? null))
  const found = await Promise.all(
    channels.map(async (channel) => {
      const mention = channel.mentions?.[viewerId]
      const message =
        mention &&
        !mention.by &&
        (await agentMessages().findOne({
          sessionId: channel.sessionId,
          userId: channel.userId,
          messageId: mention.messageId,
        }))

      if (!mention || (!message && !mention.by)) return []
      const metadata = message && parseMessageMetadata(message.metadata)

      return [
        {
          channelId: channel.sessionId,
          kind: isChannel(channel) ? 'channel' : 'agent',
          title: chatName(channel),
          messageId: mention.messageId,
          at: mention.at.toISOString(),
          invited: Boolean(mention.by),
          sender: mention.by
            ? { type: 'user', ...mention.by }
            : metadata
              ? {
                  type: metadata.sender.type,
                  id: metadata.sender.id,
                  name: metadata.sender.displayName,
                }
              : null,
          text: message ? postText(message.parts) : '',
        },
      ]
    }),
  )

  return found.flat().sort((a, b) => b.at.localeCompare(a.at))
}
