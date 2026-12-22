import { mexericaRewindEnabled } from '@/config/mexerica-rewind'

import { isRewindable } from './rules'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RewindMark } from './store'

/** The rewind in effect as clients read it; undefined when there is none. */
export function serializeRewind(mark: RewindMark | undefined) {
  if (!mark) return undefined
  const { id, messageId, at, hidden } = mark

  return { id, messageId, at: at.toISOString(), hidden }
}

/**
 * What the owner's app reads of it. `canRewind` announces the action, so an app shows it only
 * where this server has it and for a conversation it accepts.
 */
export function rewindFields(conversation: AgentConversation, isOwner: boolean, linked: boolean) {
  if (!isOwner || !mexericaRewindEnabled() || !isRewindable(conversation, linked)) return {}
  const rewind = serializeRewind(conversation.mexericaRewind)

  return { canRewind: true as const, ...(rewind ? { rewind } : {}) }
}
