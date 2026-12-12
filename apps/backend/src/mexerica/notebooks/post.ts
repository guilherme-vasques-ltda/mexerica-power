// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBotChat } from '@/lib/agent/db/archive'
import { agentMessages } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

export async function stampSignedInPost(
  channel: AgentConversation,
  post: { id: string; signedIn?: boolean; metadata: MessageMetadata },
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
    await agentMessages()
      .updateOne(
        {
          sessionId: channel.sessionId,
          userId: channel.userId,
          messageId: post.id,
          'metadata.sentAt': post.metadata.sentAt,
          'metadata.sender.id': channel.userId,
        },
        { $set: { signedInPostId: post.id } },
      )
      .catch(() => {})
  }
}
