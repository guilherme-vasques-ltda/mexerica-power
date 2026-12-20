import { queryOptions, useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../../components/sidebar/agentSessions'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { queryClient } from '../../../lib/query/client'
import { queryKeys } from '../../../lib/query/keys'

import { deliverablesEnabled, listDeliverables, readDeliverable } from './client'
import { deliverableCommentsEnabled, listComments } from './comments'
import { deliverableHistoryEnabled } from './history'

import type { DeliverableFilter } from './contract'

export const deliverableKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'mexerica-deliverables', userId] as const,
  capabilities: (teamId: string, userId: string) =>
    [...deliverableKeys.all(teamId, userId), 'capabilities'] as const,
  list: (teamId: string, userId: string, projectId: string, filter?: DeliverableFilter) =>
    [
      ...deliverableKeys.all(teamId, userId),
      'list',
      projectId,
      `${filter?.kind ?? ''}|${filter?.status ?? ''}|${filter?.folder ?? ''}`,
    ] as const,
  one: (teamId: string, userId: string, projectId: string, deliverableId: string) =>
    [...deliverableKeys.all(teamId, userId), 'item', projectId, deliverableId] as const,
  commentsCapability: (teamId: string, userId: string) =>
    [...deliverableKeys.all(teamId, userId), 'comments-capability'] as const,
  comments: (teamId: string, userId: string, projectId: string, deliverableId: string) =>
    [...deliverableKeys.all(teamId, userId), 'comments', projectId, deliverableId] as const,
  historyCapability: (teamId: string, userId: string) =>
    [...deliverableKeys.all(teamId, userId), 'history-capability'] as const,
  versions: (teamId: string, userId: string, projectId: string, deliverableId: string) =>
    [...deliverableKeys.all(teamId, userId), 'versions', projectId, deliverableId] as const,
  trash: (teamId: string, userId: string, projectId: string) =>
    [...deliverableKeys.all(teamId, userId), 'trash', projectId] as const,
}

export const deliverablesCapabilitiesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: deliverableKeys.capabilities(teamId, userId),
    queryFn: () => deliverablesEnabled(teamId),
    staleTime: 300_000,
    refetchInterval: 300_000,
    retry: false,
  })

export const deliverablesListQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  filter?: DeliverableFilter,
) =>
  queryOptions({
    queryKey: deliverableKeys.list(teamId, userId, projectId, filter),
    queryFn: () => listDeliverables(teamId, projectId, filter),
    refetchInterval: 60_000,
  })

export const deliverableQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  deliverableId: string,
) =>
  queryOptions({
    queryKey: deliverableKeys.one(teamId, userId, projectId, deliverableId),
    queryFn: () => readDeliverable(teamId, projectId, deliverableId),
  })

export const deliverableCommentsQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  deliverableId: string,
) =>
  queryOptions({
    queryKey: deliverableKeys.comments(teamId, userId, projectId, deliverableId),
    queryFn: () => listComments(teamId, projectId, deliverableId),
    refetchInterval: 60_000,
  })

/** Whether this server keeps comments on deliverables (MEP-1306); an older one says no. */
export function useDeliverableCommentsEnabled(teamId: string | undefined): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const ready = Boolean(teamId && userId)
  const check = useQuery(
    {
      queryKey: deliverableKeys.commentsCapability(teamId ?? '', userId),
      queryFn: () => deliverableCommentsEnabled(teamId ?? ''),
      staleTime: 300_000,
      refetchInterval: 300_000,
      retry: false,
      enabled: ready,
    },
    queryClient,
  )

  return ready && check.data === true
}

/** Whether this server keeps versions and a trash for deliverables (MEP-1307); an older one says
 *  no, and a deletion there is for good. */
export function useDeliverableHistoryEnabled(teamId: string | undefined): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const ready = Boolean(teamId && userId)
  const check = useQuery(
    {
      queryKey: deliverableKeys.historyCapability(teamId ?? '', userId),
      queryFn: () => deliverableHistoryEnabled(teamId ?? ''),
      staleTime: 300_000,
      refetchInterval: 300_000,
      retry: false,
      enabled: ready,
    },
    queryClient,
  )

  return ready && check.data === true
}

/** Whether this server offers project deliverables (MEP-1296); an older one says no. */
export function useDeliverablesEnabled(teamId: string | undefined): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const ready = Boolean(teamId && userId)
  const check = useQuery(
    { ...deliverablesCapabilitiesQuery(teamId ?? '', userId), enabled: ready },
    queryClient,
  )

  return ready && check.data === true
}

/** The team's conversations, shared with the sidebar's listing; undefined until read. */
export function useDeliverySessions(teamId: string | undefined, active: boolean) {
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

export function refreshDeliverables(teamId: string, userId: string, projectId?: string) {
  return queryClient.invalidateQueries({
    queryKey: projectId
      ? [...deliverableKeys.all(teamId, userId), 'list', projectId]
      : deliverableKeys.all(teamId, userId),
  })
}
