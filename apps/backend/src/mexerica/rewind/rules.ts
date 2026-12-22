import { AppError } from '@/lib/errors'
import { isBerga } from '@/mexerica/berga/marker'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** Conversations another app writes too: it would bring the messages back. */
const LINKED_SOURCES = /^(slack|discord|lark|telegram)\./

export type Rewindable = AgentConversation & { teamId: string }

/** One person's conversation with one Bot or Task, that no other app or conversation mirrors. */
export function isRewindable(
  conversation: AgentConversation,
  linked: boolean,
): conversation is Rewindable {
  return (
    Boolean(conversation.teamId) &&
    conversation.kind !== 'channel' &&
    !conversation.external &&
    !conversation.botTopicOf &&
    !isBerga(conversation) &&
    !linked &&
    !LINKED_SOURCES.test(conversation.metadata?.source ?? '')
  )
}

export function assertRewindable(
  conversation: AgentConversation,
  linked: boolean,
): asserts conversation is Rewindable {
  if (!isRewindable(conversation, linked))
    throw new AppError(409, 'rewind_unsupported', 'This conversation cannot be rewound')
}
