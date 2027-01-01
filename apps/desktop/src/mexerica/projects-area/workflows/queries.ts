// Workflows (MEP-1389): queries keyed by team and person, polled only while a run is open.
import { queryOptions } from '@tanstack/react-query'

import { queryClient, retryRead } from '../../../lib/query/client.ts'
import { queryKeys } from '../../../lib/query/keys.ts'
import { useCapability } from '../../projects/queries.ts'
import { conversationProjectId } from '../../projects/sidebar.ts'

import {
  isWorkflowAccessDenied,
  listStoppedAutomations,
  listWorkflowTemplates,
  listWorkflows,
  previewWorkflowHandoff,
} from './client.ts'
import { isOpenRun } from './contract.ts'

import type { HandoffPreviewRequest } from './contract.ts'
import type { AgentConversation } from '../../../api/agent-types.ts'

export const workflowKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'mexerica-workflows', userId] as const,
  list: (teamId: string, userId: string, projectId: string) =>
    [...workflowKeys.all(teamId, userId), 'list', projectId] as const,
  templates: (teamId: string, userId: string, projectId: string) =>
    [...workflowKeys.all(teamId, userId), 'templates', projectId] as const,
  stopped: (teamId: string, userId: string, projectId: string) =>
    [...workflowKeys.all(teamId, userId), 'stopped-automations', projectId] as const,
  handoff: (teamId: string, userId: string, projectId: string, runId: string) =>
    [...workflowKeys.all(teamId, userId), 'handoff', projectId, runId] as const,
}

export const handoffPreviewQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  runId: string,
  answer: HandoffPreviewRequest,
) =>
  queryOptions({
    queryKey: [...workflowKeys.handoff(teamId, userId, projectId, runId), answer] as const,
    queryFn: () => previewWorkflowHandoff(teamId, projectId, runId, answer),
    staleTime: 0,
    gcTime: 0,
    networkMode: 'always',
  })

export const workflowsListQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: workflowKeys.list(teamId, userId, projectId),
    queryFn: () => listWorkflows(teamId, projectId),
    retry: (failures, error) => !isWorkflowAccessDenied(error) && retryRead(failures, error),
    refetchInterval: (query) =>
      !isWorkflowAccessDenied(query.state.error) &&
      query.state.data?.runs.some(
        (run) => isOpenRun(run.status) || run.cancelledStage === 'may_finish',
      )
        ? 10_000
        : false,
  })

export const workflowTemplatesQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: workflowKeys.templates(teamId, userId, projectId),
    queryFn: () => listWorkflowTemplates(teamId, projectId),
    staleTime: 300_000,
    retry: false,
  })

/** Read afresh each time a repair is started: an automation may have come back meanwhile. */
export const stoppedAutomationsQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: workflowKeys.stopped(teamId, userId, projectId),
    queryFn: () => listStoppedAutomations(teamId, projectId),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })

/** Whether this server offers project workflows (MEP-1389); an older one says no. */
export function useWorkflowsEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'workflows')
}

/** The project's Bot conversations the person can run a workflow in. */
export function workflowConversations(
  conversations: readonly AgentConversation[] | undefined,
  projectId: string,
  userId: string,
): AgentConversation[] {
  return (conversations ?? []).filter((row) => {
    const runtime = row.agentRuntime

    if (row.kind === 'channel') return false
    if (!runtime || runtime === 'mexerica-engine') return false
    if (conversationProjectId(row) !== projectId) return false
    if (row.owner && row.owner.id !== userId) return false

    return row.isOwner !== false
  })
}

export function refreshWorkflows(teamId: string, userId: string, projectId: string) {
  return queryClient.invalidateQueries({
    queryKey: workflowKeys.list(teamId, userId, projectId),
  })
}

/** The list read again after an action failed. When this read fails too, the page keeps what it shows. */
export async function rereadWorkflows(teamId: string, userId: string, projectId: string) {
  const list = await listWorkflows(teamId, projectId).catch(() => null)

  if (list) queryClient.setQueryData(workflowKeys.list(teamId, userId, projectId), list)

  return list
}
