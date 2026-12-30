import { getConversation } from '@/lib/agent/db'
import { isChannel } from '@/lib/agent/db/channels'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { getTeamMembership } from '@/lib/identity'
import { isBerga } from '@/mexerica/berga/marker'

import type { Scope } from './store'

export async function ownedQuotaConversation({ teamId, sessionId, actorUserId }: Scope) {
  const conversation = await getConversation(sessionId, actorUserId, teamId)

  if (
    !conversation ||
    conversation.external ||
    isChannel(conversation) ||
    isBerga(conversation) ||
    !(await getTeamMembership(actorUserId, teamId)) ||
    !(await canReplyIn(conversation, actorUserId))
  )
    return null

  return conversation
}

export async function quotaScheduleConversation(scope: Scope) {
  const conversation = await ownedQuotaConversation(scope)

  return conversation?.runtimeId && !conversation.archivedAt ? conversation : null
}
