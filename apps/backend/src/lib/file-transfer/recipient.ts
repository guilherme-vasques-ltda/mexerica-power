// Who a transfer group belongs to, for the delivery checks (MEP-392 round 2). Kept apart from
// service-shared so the conversation lookup (and its imports) stays in one place.
import { getConversationBySessionId } from '@/lib/agent/db'

import type { FileTransferGroup } from '@/models'

export type GroupRecipient = {
  sessionId: string | null
  ownerUserId: string | null
  runtimeId: string | null
}

type ConversationRef = { teamId?: string; userId?: string; runtimeId?: string } | null

export type RecipientDeps = {
  conversation?: (sessionId: string) => Promise<ConversationRef>
}

/**
 * The conversation and host computer a group belongs to. The conversation is the group's own
 * session; the host computer is the one named by that conversation's runtime. A group with no
 * session belongs to whoever created it, on no particular computer.
 */
export async function groupRecipient(
  group: FileTransferGroup,
  deps: RecipientDeps = {},
): Promise<GroupRecipient> {
  if (!group.sessionId) return { sessionId: null, ownerUserId: group.userId, runtimeId: null }
  const conversation = await (deps.conversation ?? liveConversation)(group.sessionId)
  const belongs =
    conversation && conversation.teamId === group.teamId.toHexString() ? conversation : null

  return {
    sessionId: group.sessionId,
    ownerUserId: belongs?.userId ?? null,
    runtimeId: belongs?.runtimeId ?? null,
  }
}

async function liveConversation(sessionId: string): Promise<ConversationRef> {
  const found = await getConversationBySessionId(sessionId)

  return found ? { teamId: found.teamId, userId: found.userId, runtimeId: found.runtimeId } : null
}
