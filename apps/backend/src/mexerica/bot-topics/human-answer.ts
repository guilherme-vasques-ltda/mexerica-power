import { agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { answerInRoom, checkedRelayText } from './relay'
import { readOwnerTopicReply, relayRoom } from './relay-authorization'
import { getBotTopicRoot } from './root'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

type Post = {
  id: string
  text: string
  metadata: MessageMetadata
  signedIn?: boolean
  files?: object[]
}

export function ownerTopicReply(locale = 'en', direct: boolean) {
  if (!direct) return

  return (channel: AgentConversation, post: Post, persist: () => Promise<boolean>) => {
    const messageId = post.metadata.replyTo?.id
    const sender = post.metadata.sender

    if (!post.signedIn || post.files?.length || !messageId || sender.type !== 'user')
      return Promise.resolve(false)

    return replyToBotTopicQuestion(channel, sender.id, messageId, post, locale, persist)
  }
}

async function replyToBotTopicQuestion(
  channel: AgentConversation,
  userId: string,
  messageId: string,
  post: Post,
  locale: string,
  persist: () => Promise<boolean>,
) {
  const { teamId } = channel
  const botId = channel.agentSessionIds?.length === 1 && channel.agentSessionIds[0]

  if (!teamId || !botId || channel.userId !== userId || channel.group) return false
  const question = await agentMessages().findOne(
    {
      sessionId: channel.sessionId,
      userId,
      messageId,
      'metadata.botTopicRelay.kind': 'question',
    },
    { projection: { messageId: 1 } },
  )

  if (!question) return false
  const ctx = { userId, teamId, sessionId: botId, locale }
  const bot = await getBotTopicRoot(botId, ctx, false)
  const room = bot && (await relayRoom(bot, false))

  if (!bot || room?.sessionId !== channel.sessionId)
    throw new AppError(
      409,
      'bot_topic_unavailable',
      'This private question is no longer available.',
    )
  try {
    const text = await checkedRelayText(post.text)

    await answerInRoom(ctx, bot, room, question.messageId, text, {
      id: post.id,
      async persist() {
        if (await persist())
          return await readOwnerTopicReply(room, post.id, question.messageId, text)
      },
    })
  } catch {
    throw new AppError(409, 'bot_topic_unavailable', 'This private question could not be answered.')
  }

  return true
}
