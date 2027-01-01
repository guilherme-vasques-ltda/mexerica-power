// What the built-in AI said in its chats. Its stored turns keep no tool call, so a session that
// starts from them, as after a move to Pi, would know what people asked and not what it answered.
import { CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { ENGINE } from './report'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

/** More than the recent text a new session is given can hold. */
const RECENT_POSTS = 200

type Agent = Pick<
  AgentConversation,
  'sessionId' | 'agentRuntime' | 'mexericaPiMove' | 'mexericaPreviousEngine'
>

/** The chat a message came from, when it is a chat's notice. */
export const wakeOf = (message: UIMessage) => {
  const { sender, sentAt } = parseMessageMetadata(message.metadata) ?? {}

  return sender?.id.startsWith(CHANNEL_SENDER_PREFIX)
    ? { channelId: sender.id.slice(CHANNEL_SENDER_PREFIX.length), at: Date.parse(sentAt ?? '') }
    : undefined
}

const postsOf = (sessionId: string, channels: string[]) =>
  agentMessages()
    .find(
      {
        sessionId: { $in: channels },
        'metadata.sourceSessionId': sessionId,
        'metadata.sender.id': sessionId,
        'metadata.sender.agentRuntime': ENGINE,
        moderationRemovedAt: { $exists: false },
        textRemovedAt: { $exists: false },
      },
      { sort: { _id: -1 }, limit: RECENT_POSTS },
    )
    .toArray()

const textOf = ({ parts }: AgentMessage) =>
  (parts as { type?: unknown; text?: unknown }[])
    .filter(({ type }) => type === 'text')
    .map(({ text }) => String(text))
    .join('\n')

/** The same messages, each of the built-in AI's answers on the turn that gave it. */
export async function withChatAnswers(
  agent: Agent | null | undefined,
  messages: UIMessage[],
): Promise<UIMessage[]> {
  if (
    !agent ||
    !(agent.agentRuntime === ENGINE || agent.mexericaPiMove || agent.mexericaPreviousEngine)
  )
    return messages
  const wakes = messages.flatMap((message, at) => {
    const wake = message.role === 'user' ? wakeOf(message) : undefined

    return wake ? [{ ...wake, index: at }] : []
  })

  if (!wakes.length) return messages
  const posts = await postsOf(agent.sessionId, [...new Set(wakes.map((wake) => wake.channelId))])
  const answers = new Map<number, unknown[]>()

  for (const post of posts.toReversed()) {
    const sentAt = Date.parse(parseMessageMetadata(post.metadata)?.sentAt ?? '')
    const wake = wakes.findLast(({ channelId, at }) => channelId === post.sessionId && at <= sentAt)
    const reply = wake && messages.findIndex((m, at) => at > wake.index && m.role === 'assistant')

    if (reply === undefined || reply < 0) continue
    const input = { channelId: post.sessionId, text: textOf(post) }

    answers.set(reply, [...(answers.get(reply) ?? []), { type: 'tool-channel_post', input }])
  }

  return messages.map((message, at) => {
    const given = answers.get(at)

    return given
      ? { ...message, parts: [...(given as UIMessage['parts']), ...message.parts] }
      : message
  })
}
