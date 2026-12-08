// Who a person's channel post wakes: a reply to a Bot's post, or an @Name naming a Bot of the
// channel, wakes only the Bots it addresses. Any other post wakes every Bot, as before, unless
// the Jev classifier, when it is on, picks who answers.
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { jevPick } from './channel-router-jev'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type Addressing = { text: string; metadata: MessageMetadata }

export async function addressedAgents(
  channel: Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>,
  recipients: string[],
  post: Addressing | undefined,
): Promise<string[]> {
  if (!post || recipients.length < 2) return recipients
  const addressed = new Set([
    ...(await repliedAgent(channel, post.metadata)),
    ...(await namedAgents(recipients, post.text)),
  ])
  const picked = recipients.filter((id) => addressed.has(id))

  if (picked.length > 0) return picked

  return (await jevPick(channel, recipients, post)) ?? recipients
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
    .flatMap(({ sessionId, title }) => (title.trim() ? [{ sessionId, name: title.trim() }] : []))
    .sort((a, b) => b.name.length - a.name.length)
  let rest = text.toLocaleLowerCase()
  const found: string[] = []

  for (const { sessionId, name } of named) {
    const pattern = new RegExp(`@${escapeRegExp(name.toLocaleLowerCase())}${WORD_END}`, 'u')

    if (!pattern.test(rest)) continue
    found.push(sessionId)
    rest = rest.replace(new RegExp(pattern.source, 'gu'), ' ')
  }

  return found
}

const WORD_END = String.raw`(?![\p{L}\p{N}_])`
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
