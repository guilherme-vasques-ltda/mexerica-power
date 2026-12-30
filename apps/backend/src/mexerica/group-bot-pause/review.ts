import { guestHiddenPosts } from '@/lib/agent/db/bot-guests'
import { postText } from '@/lib/agent/db/channels'
import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { botContextOnly } from '../channel-mentions'
import { withLegacyRecipients } from '../channel-router'

import { groupBotPause } from './state'
import { groupBotPauseReceipt } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'

const REVIEW_LIMIT = 20

/** An authorized owner sees only this Bot's calls and replies in the pause window. */
export async function reviewGroupBotPause(
  channel: AgentConversation,
  bot: Pick<AgentConversation, 'sessionId' | 'userId'>,
) {
  const receipt = await groupBotPauseReceipt(channel, bot.sessionId)
  const pause = groupBotPause(channel, bot.sessionId)!.paused!
  const hidden = await guestHiddenPosts(channel.sessionId, bot.sessionId, bot.userId)
  const messages = []
  const posts = agentMessages()
    .find({
      ...(hidden ? { $nor: hidden } : {}),
      sessionId: channel.sessionId,
      userId: channel.userId,
      index: { $gte: pause.from, $lt: receipt.through },
      'metadata.sender.type': 'user',
      'metadata.requestId': { $exists: false },
    })
    .sort({ index: -1 })

  try {
    for await (const post of posts) {
      const stored = parseMessageMetadata(post.metadata)

      if (!post.messageId || !stored) continue
      const text = postText(post.parts)
      const metadata = await withLegacyRecipients(channel, { text, metadata: stored })

      if (botContextOnly(metadata, bot.sessionId)) continue
      if (!metadata.botMentions && channel.agentSessionIds?.length !== 1) continue
      if (messages.length === REVIEW_LIMIT) return { receipt, messages, more: true }
      messages.push({
        id: post.messageId,
        text,
        author: metadata.sender.displayName,
        sentAt: metadata.sentAt,
      })
    }

    return { receipt, messages, more: false }
  } finally {
    await posts.close()
  }
}
