import { mexericaRewindEnabled } from '@/config/mexerica-rewind'

import { isRewindable } from './rules'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RewindMark } from './store'

/** What was set aside and can return, oldest first, as clients read it. */
export function serializeRewinds(marks: RewindMark[] = []) {
  return marks.map(({ id, messageId, at, hidden }) => ({
    id,
    messageId,
    at: at.toISOString(),
    hidden,
  }))
}

/**
 * What the owner's app reads of it. `canRewind` announces the action, so an app shows it only
 * where this server has it and for a conversation it accepts.
 */
export function rewindFields(conversation: AgentConversation, isOwner: boolean, linked: boolean) {
  if (!isOwner || !mexericaRewindEnabled() || !isRewindable(conversation, linked)) return {}
  const rewinds = serializeRewinds(conversation.mexericaRewinds)

  return { canRewind: true as const, ...(rewinds.length > 0 ? { rewinds } : {}) }
}
