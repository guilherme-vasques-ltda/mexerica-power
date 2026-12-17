import { resolveChannelReplyQuote } from '@/mexerica/quote/resolve-reply-quote'

import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'

/**
 * What a reply quotes: a snapshot of the post in this channel with that id, or
 * at that index (what an agent reads), or a validated selected excerpt, so the
 * quote stays when the original goes. None for a post the channel lacks.
 */
export function replyQuote(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  ref: unknown,
): Promise<MessageMetadata['replyTo']> {
  return resolveChannelReplyQuote(channel, ref)
}
