// Mexerica (MEP-1570): where a Trigger's fire would run, resolved now the way the fire resolves
// it, so an early wake never starts a Box the fire would refuse, a Bot topic included (the turn's
// own admission, conversation-turn admitsDelivery, refuses a fire there). Only reads: a refusal here
// pauses nothing (the fire does that, trigger-executor-authorization), and a Task whose agent
// was never chosen is left to the fire, which chooses and stores it.
import { admitsDelivery } from '@/lib/agent/conversation-turn'
import { getConversationBySessionId } from '@/lib/agent/db'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { triggerMetadata } from '@/lib/agent/trigger-executor-context'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

/** The runtime the fire would use and whether it is up, or why the fire would not run there. */
export type Placement = { runtimeId: string; online: boolean } | { refused: string }

/**
 * The Task is the Trigger's team's and not archived, and its owner still a member (as
 * resolveExecutionAuthorization); the owner may still use that computer and agent
 * (resolveConversationChatRuntime). Offline is the placement that resolution just authorized.
 */
export async function firePlacement(trigger: AgentTrigger): Promise<Placement> {
  const target = trigger.targetSessionId
    ? await getConversationBySessionId(trigger.targetSessionId)
    : null

  if (!target?.teamId || target.teamId !== trigger.teamId) return { refused: 'task_team' }
  if (target.archivedAt) return { refused: 'task_archived' }
  if (!(await getTeamMembership(target.userId, target.teamId))) return { refused: 'owner_left' }
  // The message the fire delivers, as the turn admits it (trigger-executor).
  const fire = buildPendingUserMessage({
    renderedText: '',
    source: 'agent.resource',
    actorUserId: target.userId,
    metadata: triggerMetadata(trigger),
  })
  const to = { userId: target.userId, teamId: target.teamId, targetSessionId: target.sessionId }

  if (target.kind !== 'channel' && !(await admitsDelivery(to, target, fire)))
    return { refused: 'task_not_admitted' }
  // Resolving an unpinned Task picks and stores its agent; only the fire does that.
  if (!target.agentRuntime || !target.runtimeId) return { refused: 'unpinned' }
  try {
    const resolved = await resolveConversationChatRuntime(target.teamId, target, {
      userId: target.userId,
      sessionId: target.sessionId,
    })

    return { runtimeId: resolved.runtimeId ?? target.runtimeId, online: true }
  } catch (error) {
    const details = (error as AppError).details as { runtimeId?: unknown } | undefined

    if (
      error instanceof AppError &&
      error.code === 'runtime_offline' &&
      typeof details?.runtimeId === 'string'
    )
      return { runtimeId: details.runtimeId, online: false }

    return { refused: error instanceof AppError ? error.code : 'unresolved' }
  }
}
