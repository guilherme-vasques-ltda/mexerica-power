// Workflows (MEP-1389): queries keyed by team and person, polled only while a run is open.
import { queryOptions, useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../../components/sidebar/agentSessions.ts'
import { useCurrentUser } from '../../../hooks/useCurrentUser.ts'
import { queryClient } from '../../../lib/query/client.ts'
import { queryKeys } from '../../../lib/query/keys.ts'
import { conversationProjectId } from '../../projects/sidebar.ts'

import {
  listStoppedAutomations,
  listWorkflowTemplates,
  listWorkflows,
  workflowsEnabled,
} from './client.ts'
import { isOpenRun } from './contract.ts'

import type { AgentConversation } from '../../../api/agent-types.ts'

export const workflowKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'mexerica-workflows', userId] as const,
  capabilities: (teamId: string, userId: string) =>
    [...workflowKeys.all(teamId, userId), 'capabilities'] as const,
  list: (teamId: string, userId: string, projectId: string) =>
    [...workflowKeys.all(teamId, userId), 'list', projectId] as const,
  templates: (teamId: string, userId: string, projectId: string) =>
    [...workflowKeys.all(teamId, userId), 'templates', projectId] as const,
  stopped: (teamId: string, userId: string, projectId: string) =>
    [...workflowKeys.all(teamId, userId), 'stopped-automations', projectId] as const,
}

export const workflowsCapabilitiesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: workflowKeys.capabilities(teamId, userId),
    queryFn: () => workflowsEnabled(teamId),
    staleTime: 300_000,
    refetchInterval: 300_000,
    retry: false,
  })

export const workflowsListQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: workflowKeys.list(teamId, userId, projectId),
    queryFn: () => listWorkflows(teamId, projectId),
    refetchInterval: (query) =>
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
  const userId = useCurrentUser()?.id ?? ''
  const ready = Boolean(teamId && userId)
  const check = useQuery(
    { ...workflowsCapabilitiesQuery(teamId ?? '', userId), enabled: ready },
    queryClient,
  )

  return ready && check.data === true
}

/** The team's conversations, shared with the sidebar's listing; undefined until read. */
export function useWorkflowSessions(teamId: string | undefined, active: boolean) {
  const available =
    typeof window !== 'undefined' &&
    typeof (window.api as { agentListConversations?: unknown } | undefined)
      ?.agentListConversations === 'function'
  const query = useQuery(
    { ...agentSessionsQuery(teamId ?? ''), enabled: active && Boolean(teamId) && available },
    queryClient,
  )

  return query.data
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
