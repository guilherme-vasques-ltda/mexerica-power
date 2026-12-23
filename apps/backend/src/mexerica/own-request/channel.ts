import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Page = {
  messages: {
    messageId: string
    index?: number
    sender: { type: string; fromOwner?: boolean } | null
  }[]
}

/**
 * Whether a chat's notice is the agent owner's own request (MEP-1735): the newest post it brings
 * that no agent wrote is the owner's, or their automation's. A teammate writing last makes it theirs.
 */
export async function noticeAskedBy(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  page: Page,
  ownerId: string,
): Promise<string | undefined> {
  const last = page.messages.findLast(({ sender }) => sender?.type !== 'agent')

  if (last?.sender?.type === 'user') return last.sender.fromOwner ? ownerId : undefined
  if (last?.sender?.type !== 'system') return undefined
  const post = await agentMessages().findOne({
    sessionId: channel.sessionId,
    userId: channel.userId,
    messageId: last.messageId,
  })

  return parseMessageMetadata(post?.metadata)?.askedBy
}

/** What a chat's notice says of who asked: that, and where the posts it brings start. */
export const noticeAsk = async (...args: Parameters<typeof noticeAskedBy>) => ({
  askedBy: await noticeAskedBy(...args),
  postsFrom: args[1].messages[0]?.index,
})
