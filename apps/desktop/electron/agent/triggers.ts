import { callJson, teamQuery } from './http'

import type {
  AgentTrigger,
  DeleteAgentTriggerResult,
  TriggerExecutionPage,
  TriggerExecutionQuery,
  UpdateAgentTriggerInput,
} from '../../src/api/agent-trigger-types'

export type {
  AgentTrigger,
  AgentTriggerType,
  DeleteAgentTriggerResult,
  TriggerExecutionQuery,
  UpdateAgentTriggerInput,
} from '../../src/api/agent-trigger-types'

export async function listAgentTriggerExecutions(
  triggerId: string,
  options?: TriggerExecutionQuery,
  teamId?: string,
): Promise<TriggerExecutionPage> {
  const query = new URLSearchParams()

  if (teamId) query.set('teamId', teamId)
  if (options?.limit !== undefined) query.set('limit', String(options.limit))
  if (options?.cursor) query.set('cursor', options.cursor)
  if (options?.status) query.set('status', options.status)

  return callJson<TriggerExecutionPage>(
    'GET',
    `/agent/triggers/${encodeURIComponent(triggerId)}/executions?${query}`,
  )
}

export async function listAgentTriggers(
  teamId?: string,
  targetSessionId?: string,
): Promise<AgentTrigger[]> {
  const query = new URLSearchParams()

  if (teamId) query.set('teamId', teamId)
  if (targetSessionId) query.set('targetSessionId', targetSessionId)

  return callJson<AgentTrigger[]>('GET', `/agent/triggers?${query.toString()}`)
}

export async function getAgentTrigger(triggerId: string, teamId?: string): Promise<AgentTrigger> {
  return callJson<AgentTrigger>(
    'GET',
    `/agent/triggers/${encodeURIComponent(triggerId)}${teamQuery(teamId)}`,
  )
}

export async function updateAgentTrigger(
  triggerId: string,
  patch: UpdateAgentTriggerInput,
  teamId?: string,
): Promise<AgentTrigger> {
  return callJson<AgentTrigger>(
    'PATCH',
    `/agent/triggers/${encodeURIComponent(triggerId)}${teamQuery(teamId)}`,
    patch,
  )
}

export async function deleteAgentTrigger(
  triggerId: string,
  teamId?: string,
): Promise<DeleteAgentTriggerResult> {
  return callJson<DeleteAgentTriggerResult>(
    'DELETE',
    `/agent/triggers/${encodeURIComponent(triggerId)}${teamQuery(teamId)}`,
  )
}
