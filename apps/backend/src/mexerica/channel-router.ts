// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Who a person's channel post wakes: a reply to a Bot's post, or an @Name naming a Bot of the
// channel, wakes only the Bots it addresses. Any other post, a post that is not a person's (a
// trigger's, say) or a failed lookup wakes every Bot, as before, unless
// the Jev classifier, when it is on, picks who answers a person's post the rule left open.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { logError } from '@/lib/observability'

import { botContextOnly, namedRecipients } from './channel-mentions'
import { jevPick } from './channel-router-jev'
import { canPauseGroupBotIn } from './group-bot-pause/view'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type Addressing = { text: string; metadata: MessageMetadata }

/**
 * Save the reply recipient with explicit calls before persistence. On reconnect, a quoted
 * person, a removed Bot, or a later change to the original post cannot cause a broadcast.
 */
export async function withReplyRecipient(
  channel: AgentConversation,
  metadata: MessageMetadata,
): Promise<MessageMetadata> {
  if (!metadata.botMentions || !metadata.replyTo?.id) return metadata
  const [id] = await repliedAgent(channel, metadata)

  if (!id || !channel.agentSessionIds?.includes(id) || !botContextOnly(metadata, id))
    return metadata

  return { ...metadata, botMentions: [{ id, mode: 'wake' }, ...metadata.botMentions] }
}

/** Legacy calls and replies in groups retain their recipients for later review and reconnect. */
export async function withLegacyRecipients(
  channel: AgentConversation,
  post: Addressing,
): Promise<MessageMetadata> {
  const ids = channel.agentSessionIds ?? []
  const { metadata } = post

  if (
    metadata.sender.type !== 'user' ||
    metadata.botMentions ||
    (!metadata.replyTo && ids.length < 2)
  )
    return metadata
  const explicit = await legacyRecipients(channel, ids, post)

  return explicit
    ? { ...metadata, botMentions: explicit.map((id) => ({ id, mode: 'wake' })) }
    : metadata
}

async function legacyRecipients(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  recipients: string[],
  post: Addressing,
): Promise<string[] | undefined> {
  const replied = await repliedAgent(channel, post.metadata)
  const named = await namedAgents(recipients, post.text)
  const addressed = new Set([...replied, ...named.ids])
  const picked = recipients.filter((id) => addressed.has(id))

  return replied.length || named.matched ? picked : undefined
}

export async function addressedAgents(
  channel: Parameters<typeof canPauseGroupBotIn>[0] &
    Pick<AgentConversation, 'sessionId' | 'teamId'>,
  recipients: string[],
  post: Addressing | undefined,
): Promise<string[]> {
  if (!post || post.metadata.sender.type !== 'user') return recipients
  if (post.metadata.botMentions)
    return recipients.filter((id) => !botContextOnly(post.metadata, id))
  if (recipients.length < 2) return recipients
  try {
    return (
      (await legacyRecipients(channel, recipients, post)) ??
      (await jevPick(channel, recipients, post)) ??
      recipients
    )
  } catch (error) {
    logError('mexerica.channel_router.failed', error, { channel_id: channel.sessionId })

    return canPauseGroupBotIn(channel) && (post.metadata.replyTo || post.text.includes('@'))
      ? []
      : recipients
  }
}

async function repliedAgent(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  metadata: MessageMetadata,
): Promise<string[]> {
  const id = metadata.replyTo?.id

  if (!id) return []
  const original = await agentMessages().findOne(
    { sessionId: channel.sessionId, userId: channel.userId, messageId: id },
    { projection: { metadata: 1 } },
  )
  const sender = parseMessageMetadata(original?.metadata)?.sender

  return sender?.type === 'agent' ? [sender.id] : []
}

/** The longest name wins where one Bot's name starts another's ("@Ana Maria" is not "@Ana"). */
async function namedAgents(recipients: string[], text: string) {
  if (!text.includes('@')) return { ids: [], matched: false }
  const bots = await agentConversations()
    .find({ sessionId: { $in: recipients } }, { projection: { sessionId: 1, title: 1 } })
    .toArray()

  return namedRecipients(
    text,
    bots.map(({ sessionId, title }) => ({ id: sessionId, name: title })),
  )
}
