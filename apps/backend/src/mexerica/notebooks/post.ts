// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBotChat } from '@/lib/agent/db/archive'
import { agentMessages } from '@/lib/agent/db/shared'
import { publicSearchUnavailable } from '@/mexerica/engine/public-search-policy'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { SearchConsent } from '@/mexerica/engine/public-search-policy'

export async function stampSignedInPost(
  channel: AgentConversation,
  post: { id: string; signedIn?: boolean; metadata: MessageMetadata; publicSearch?: SearchConsent },
  authorSessionId?: string,
) {
  // Session proof never comes from client-supplied message metadata. If the
  // optional stamp fails, the chat proceeds without private notebook access.
  if (
    post.signedIn &&
    !authorSessionId &&
    isBotChat(channel) &&
    post.metadata.sender.type === 'user' &&
    post.metadata.sender.id === channel.userId
  ) {
    const stamp = await agentMessages()
      .updateOne(
        {
          sessionId: channel.sessionId,
          userId: channel.userId,
          messageId: post.id,
          'metadata.sentAt': post.metadata.sentAt,
          'metadata.sender.id': channel.userId,
        },
        {
          $set: {
            signedInPostId: post.id,
            ...(post.publicSearch && { publicSearchConsent: post.publicSearch }),
          },
        },
      )
      .catch(() => undefined)

    if (post.publicSearch && stamp?.modifiedCount !== 1) throw publicSearchUnavailable()
  }
}

/** Whether the owner typed this post in the chat, signed in to the app. */
export async function signedInOwnerPost(userId: string, channel: string, messageId: string) {
  return Boolean(
    await agentMessages().findOne(
      {
        sessionId: channel,
        userId,
        messageId,
        signedInPostId: messageId,
        role: 'user',
        'metadata.sender.type': 'user',
        'metadata.sender.id': userId,
        'metadata.source': 'nuphos',
        'metadata.cliTokenId': { $exists: false },
        'metadata.unattested': { $exists: false },
      },
      { projection: { _id: 1 } },
    ),
  )
}
