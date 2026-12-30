import { canReply, conversationAccess, isParticipant } from '@/lib/agent/db/access'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** A subject can only be opened by a person who is still a member of its group. */
export function groupSubjectAccess(group: AgentConversation | null, userId: string) {
  if (
    group?.kind !== 'channel' ||
    !group.group ||
    !group.teamId ||
    group.external ||
    group.externalBotDirectLink ||
    group.externalBotPrivateRoom
  )
    return null
  if (group.userId !== userId && !isParticipant(group, userId)) return null
  const access = conversationAccess(group, userId)

  return access ? { canWrite: canReply(access) && !group.archivedAt } : null
}
