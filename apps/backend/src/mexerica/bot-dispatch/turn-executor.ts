import { executeConversationTurn } from '@/lib/agent/conversation-turn'
import { getConversationBySessionId } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { getTeamMembership } from '@/lib/identity'

import { canActorDispatchBot } from './auth'
import { resolveBotAncestor } from './resource-guard'

import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'

/**
 * Execute a durably queued Bot dispatch turn on the BullMQ worker after
 * revalidating session ownership, Bot ancestry, team membership, and
 * integration access.
 */
export async function executeBotDispatchTurn(job: BotDispatchTurnJob): Promise<void> {
  const conversation = await getConversationBySessionId(job.sessionId)

  if (
    !conversation?.teamId ||
    conversation.archivedAt ||
    conversation.userId !== job.userId ||
    conversation.teamId !== job.teamId
  ) {
    return
  }
  const bot = await resolveBotAncestor(conversation)

  if (bot?.sessionId !== job.botSessionId) return
  if (job.verifiedActorUserId) {
    if (!(await getTeamMembership(job.verifiedActorUserId, conversation.teamId))) return
    if (!canActorDispatchBot({ bot, verifiedActorUserId: job.verifiedActorUserId })) return
    const resource = conversation.linkedResources?.find((entry) => entry.key === job.resourceKey)

    if (
      resource &&
      !(await resourceCredentialAllowed(conversation, resource, job.verifiedActorUserId))
    ) {
      return
    }
  }
  await executeConversationTurn(
    {
      userId: conversation.userId,
      teamId: conversation.teamId,
      targetSessionId: conversation.sessionId,
      messageId: job.messageId,
      locale: job.locale,
    },
    conversation,
    job.promptText,
    'agent.resource',
    systemSender(`mexerica-webhook:${job.provider}`, job.senderName),
  )
}
