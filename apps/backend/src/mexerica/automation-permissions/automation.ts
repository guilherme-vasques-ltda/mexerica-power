// Automation permissions (MEP-1790): the automation as it is stored now, and whether a permission can
// hold for it. Read again on every call, never kept from the start of a run.
import { ObjectId } from 'mongodb'

import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { getTeamMembership } from '@/lib/identity'
import { supportOf } from '@/mexerica/agent-capabilities'

import { permissionBasis } from './rule'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

/**
 * `ready`: permissions decide. `full_access`: the Bot already runs without asking. `not_applied`:
 * its AI does not ask before each action, or asks without saying enough. `not_started`: the Bot has
 * no computer yet, so a folder would name nothing.
 */
export type PermissionState = 'ready' | 'full_access' | 'not_applied' | 'not_started'

/** What starts by its owner's own rule, with no text from outside. */
const STANDING = new Set<string>(['cron', 'place'])

export type StandingAutomation = {
  trigger: AgentTrigger
  conversation: AgentConversation
  state: PermissionState
  basis?: string
}

/** An automation of this owner that starts by time or by place, still in the team, that wakes their own conversation. */
export async function standingAutomation(scope: {
  triggerId: string
  teamId: string
  userId: string
}): Promise<StandingAutomation | null> {
  const { triggerId, teamId, userId } = scope

  if (!ObjectId.isValid(triggerId)) return null
  const trigger = await agentTriggers().findOne({ _id: new ObjectId(triggerId), teamId, userId })

  if (!trigger || !STANDING.has(trigger.triggerType) || !trigger.targetSessionId) return null
  const [conversation, member] = await Promise.all([
    getConversationBySessionId(trigger.targetSessionId),
    getTeamMembership(userId, teamId),
  ])

  if (
    !member ||
    !conversation ||
    conversation.userId !== userId ||
    conversation.teamId !== teamId ||
    conversation.archivedAt ||
    conversation.kind === 'channel'
  )
    return null
  const { runtimeId } = conversation

  if (!runtimeId) return { trigger, conversation, state: 'not_started' }

  return {
    trigger,
    conversation,
    state:
      supportOf(conversation.agentRuntime, 'automationPermissions') !== 'mexerica'
        ? 'not_applied'
        : (await getSessionBypass(conversation.sessionId, userId))
          ? 'full_access'
          : 'ready',
    basis: permissionBasis({
      messageTemplate: trigger.messageTemplate,
      targetSessionId: trigger.targetSessionId,
      runtimeId,
    }),
  }
}
