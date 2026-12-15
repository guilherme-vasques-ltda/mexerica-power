// Who a person's channel post wakes: a reply to a Bot's post, or an @Name naming a Bot of the
// channel, wakes only the Bots it addresses. Any other post, a post that is not a person's (a
// trigger's, say) or a failed lookup wakes every Bot, as before, unless
// the Jev classifier, when it is on, picks who answers a person's post the rule left open.
// A post whose Bot chips say who they wake or only cite (MEP-792) is decided by them alone.
import { botMentionIntent, maskBotMentions } from '@/lib/agent/channel-bot-mention-types'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { logError } from '@/lib/observability'

import { jevPick } from './channel-router-jev'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type Addressing = { text: string; metadata: MessageMetadata }

export async function addressedAgents(
  channel: Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>,
  recipients: string[],
  post: Addressing | undefined,
): Promise<string[]> {
  if (!post || post.metadata.sender.type !== 'user') return recipients
  const decided = post.metadata.channelWakeAgentIds

  // Decided as it was stored: only those Bots, and none for a post that only cites.
  if (decided) return [...new Set(recipients)].filter((id) => decided.includes(id))
  if (post.metadata.botMentions?.length) return chipAddressedAgents(channel, recipients, post)
  if (recipients.length < 2) return recipients
  try {
    const addressed = new Set([
      ...(await repliedAgent(channel, post.metadata)),
      ...(await namedAgents(recipients, post.text)),
    ])
    const picked = recipients.filter((id) => addressed.has(id))

    if (picked.length > 0) return picked

    return (await jevPick(channel, recipients, post)) ?? recipients
  } catch (error) {
    logError('mexerica.channel_router.failed', error, { channel_id: channel.sessionId })

    return recipients
  }
}

/**
 * Who a post with Bot chips wakes: the Bots a chip wakes, any `@Name` typed outside the chips,
 * and the replied-to Bot unless the post only cites it. Nobody is a final answer here, with no
 * Jev and no everyone: the person said who. A failed lookup only loses what it looked up.
 */
async function chipAddressedAgents(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  recipients: string[],
  post: Addressing,
): Promise<string[]> {
  if (recipients.length === 0) return []
  const mentions = post.metadata.botMentions ?? []
  const { wake, referenceOnly } = botMentionIntent(mentions)
  const failed = (error: unknown): string[] => {
    logError('mexerica.channel_router.chips_failed', error, { channel_id: channel.sessionId })

    return []
  }
  const [named, replied] = await Promise.all([
    namedAgents(recipients, maskBotMentions(post.text, mentions)).catch(failed),
    repliedAgent(channel, post.metadata).catch(failed),
  ])

  for (const id of named) wake.add(id)
  for (const id of replied) if (!referenceOnly.has(id) || wake.has(id)) wake.add(id)

  return [...new Set(recipients)].filter((id) => wake.has(id))
}

/**
 * A person's post with Bot chips keeps who they woke, decided once as it is stored, so a
 * reconnect or a reminder later wakes no Bot the post only cited.
 */
export async function withChipWakes<P extends Addressing>(
  channel: Pick<AgentConversation, 'sessionId' | 'userId' | 'agentSessionIds'>,
  post: P,
): Promise<P> {
  const { metadata } = post

  if (metadata.sender.type !== 'user' || !metadata.botMentions?.length) return post
  const channelWakeAgentIds = await chipAddressedAgents(
    channel,
    channel.agentSessionIds ?? [],
    post,
  )

  return { ...post, metadata: { ...metadata, channelWakeAgentIds } }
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
async function namedAgents(recipients: string[], text: string): Promise<string[]> {
  if (!text.includes('@')) return []
  const bots = await agentConversations()
    .find({ sessionId: { $in: recipients } }, { projection: { sessionId: 1, title: 1 } })
    .toArray()
  const named = bots
    .flatMap(({ sessionId, title }) => (title?.trim() ? [{ sessionId, name: title.trim() }] : []))
    .sort((a, b) => b.name.length - a.name.length)
  let rest = text.toLocaleLowerCase()
  const found: string[] = []

  for (const { sessionId, name } of named) {
    const pattern = new RegExp(
      `${WORD_START}@${escapeRegExp(name.toLocaleLowerCase())}${WORD_END}`,
      'u',
    )

    if (!pattern.test(rest)) continue
    found.push(sessionId)
    rest = rest.replace(new RegExp(pattern.source, 'gu'), ' ')
  }

  return found
}

const WORD_START = String.raw`(?<![\p{L}\p{N}_.+-])`
const WORD_END = String.raw`(?![\p{L}\p{N}_])`
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
