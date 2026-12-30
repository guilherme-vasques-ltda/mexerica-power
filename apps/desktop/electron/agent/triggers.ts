import { callJson, teamQuery } from './http'

import type {
  AgentTrigger,
  AgentTriggerItems,
  AgentTriggerQuote,
  CreateAgentTriggerInput as NewTrigger,
  RunAgentTriggerResult,
  UpdateAgentTriggerInput as TriggerPatch,
} from '../../src/api/agent-trigger-types'

export type UpdateAgentTriggerInput = TriggerPatch
export type CreateAgentTriggerInput = NewTrigger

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

export async function createAgentTrigger(
  input: CreateAgentTriggerInput,
  teamId: string,
): Promise<AgentTrigger> {
  if (input.copyFrom) {
    const { id, configRevision } = input.copyFrom
    const { name, messageTemplate, targetSessionId, dedupeKey } = input

    return callJson<AgentTrigger>(
      'POST',
      `/agent/triggers/${encodeURIComponent(id)}/copy${teamQuery(teamId)}`,
      { name, messageTemplate, targetSessionId, dedupeKey, configRevision },
    )
  }

  const route = input.calendarRoutine ? '/agent/triggers/ready-routine' : '/agent/triggers'

  return callJson<AgentTrigger>('POST', route, { ...input, teamId })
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

export async function agentTriggerItems(
  triggerId: string,
  teamId?: string,
): Promise<AgentTriggerItems> {
  return callJson<AgentTriggerItems>(
    'GET',
    `/agent/triggers/${encodeURIComponent(triggerId)}/items${teamQuery(teamId)}`,
  )
}

export async function agentTriggerQuote(
  triggerId: string,
  itemId: string,
  versionId: string,
  teamId: string,
) {
  const query = new URLSearchParams({ teamId, versionId })

  return callJson<AgentTriggerQuote>(
    'GET',
    `/agent/triggers/${encodeURIComponent(triggerId)}/items/${encodeURIComponent(itemId)}/quote?${query}`,
  )
}

export async function agentTriggerItemAgain(
  triggerId: string,
  itemId: string,
  again: boolean,
  teamId?: string,
): Promise<AgentTriggerItems> {
  return callJson<AgentTriggerItems>(
    'PATCH',
    `/agent/triggers/${encodeURIComponent(triggerId)}/items/${encodeURIComponent(itemId)}${teamQuery(teamId)}`,
    { again },
  )
}
