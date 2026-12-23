// What a rewind takes out of a conversation (MEP-1551). The messages move whole to their own
// collection, so every reader of the transcript stops seeing them without a filter of its own,
// and nothing is lost: undoing the rewind moves them back.
import { db } from '@/lib/db'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

/** Messages set aside after a reply, as the conversation lists them. */
export type RewindMark = {
  id: string
  /** The reply they came after. While it is itself set aside, they wait for it to return. */
  messageId: string
  at: Date
  /** How many messages were taken out. */
  hidden: number
}

/** Fields that restate the messages taken out, so they leave and return with them. */
export type AsideState = Partial<
  Pick<AgentConversation, 'compactionSummary' | 'compactionMessageCount' | 'checkpoint'>
>

export type ConversationRewind = {
  _id: string
  teamId: string
  sessionId: string
  /** The conversation's owner, the only one who rewinds it. */
  userId: string
  anchorIndex: number
  mark: RewindMark
  aside: AsideState
  /** In a 1:1 chat with a Bot (MEP-1787): what left the Bot's own conversation with it. */
  bot?: { sessionId: string; fromIndex?: number; aside: AsideState; readIndex?: number }
  undoneAt?: Date
}

export type RewoundMessage = AgentMessage & { rewindId: string; teamId: string }

export const REWINDS_COLLECTION = 'mexerica_conversation_rewinds'
export const REWOUND_MESSAGES_COLLECTION = 'mexerica_rewound_messages'

export const conversationRewinds = () => db().collection<ConversationRewind>(REWINDS_COLLECTION)
export const rewoundMessages = () => db().collection<RewoundMessage>(REWOUND_MESSAGES_COLLECTION)

export function setupConversationRewindIndexes() {
  return Promise.all([
    conversationRewinds().createIndex({ teamId: 1 }),
    conversationRewinds().createIndex({ userId: 1 }),
    rewoundMessages().createIndex({ rewindId: 1, index: 1 }),
    rewoundMessages().createIndex({ sessionId: 1, messageId: 1 }),
    rewoundMessages().createIndex({ teamId: 1 }),
    rewoundMessages().createIndex({ userId: 1 }),
  ])
}
