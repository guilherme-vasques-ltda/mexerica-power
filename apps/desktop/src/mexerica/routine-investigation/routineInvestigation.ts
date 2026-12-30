// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'
import { queryKeys } from '../../lib/query/keys'
import { listWorkflows, listWorkflowTemplates } from '../projects-area/workflows/client'
import { conversationProjectId } from '../projects/sidebar'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { BergaAttentionItem } from '../berga/contract'

export const routineInvestigationKeys = {
  trigger: (teamId: string, userId: string, triggerId: string | undefined) =>
    [...queryKeys.team(teamId), 'routine-investigation', userId, triggerId] as const,
  workflows: (key: readonly unknown[], sessionId: string | undefined) =>
    [...key, 'workflows', sessionId] as const,
}

export async function loadNoticedTrigger(teamId: string, userId: string, item: BergaAttentionItem) {
  const triggers = await api.agentListTriggers(teamId, item.sessionId)

  return triggers.find((trigger) => trigger.id === item.triggerId && trigger.userId === userId)
}

export function stillPaused(trigger: AgentTrigger, revision: number | undefined, now = Date.now()) {
  return (
    (trigger.configRevision ?? 0) === revision &&
    !trigger.enabled &&
    (!trigger.expiresAt || Date.parse(trigger.expiresAt) > now) &&
    (Boolean(trigger.autoPausedAt) || trigger.executionAuthorizationStatus === 'invalid')
  )
}

export async function investigationWorkflows(teamId: string, userId: string, sessionId: string) {
  const conversation = await api.agentGetConversation(sessionId, teamId, {
    messages: 'omit',
    runtimeState: 'omit',
  })
  const projectId = conversationProjectId(conversation)

  if (!conversation.isOwner || !projectId) return
  const [listing, templates] = await Promise.all([
    listWorkflows(teamId, projectId),
    listWorkflowTemplates(teamId, projectId),
  ])

  if (!listing.library?.canEdit || !templates.some(({ id }) => id === 'stopped-automation')) return

  return {
    projectId,
    workflows: listing.workflows.filter(
      (workflow) =>
        workflow.enabled &&
        workflow.createdBy === userId &&
        workflow.stages.some(
          (stage) => stage.kind === 'repair_action' && stage.action === 'automation_resume',
        ),
    ),
  }
}
