import { callJson, teamQuery } from './http'

import type {
  AgentTrigger,
  DeleteAgentTriggerResult,
  RunAgentTriggerResult,
  UpdateAgentTriggerInput as TriggerPatch,
} from '../../src/api/agent-trigger-types'

export type UpdateAgentTriggerInput = TriggerPatch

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

export async function runAgentTrigger(
  triggerId: string,
  requestId: string,
  teamId?: string,
): Promise<RunAgentTriggerResult> {
  return callJson<RunAgentTriggerResult>(
    'POST',
    `/agent/triggers/${encodeURIComponent(triggerId)}/test-fire${teamQuery(teamId)}`,
    { requestId },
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
