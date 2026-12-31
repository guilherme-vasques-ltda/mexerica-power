import { queryOptions } from '@tanstack/react-query'

import { queryClient } from '../../../lib/query/client'
import { queryKeys } from '../../../lib/query/keys'
import { useCapability } from '../../projects/queries'

import { listDeliverables, readDeliverable } from './client'
import { listComments } from './comments'

import type { DeliverableFilter } from './contract'

export const deliverableKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'mexerica-deliverables', userId] as const,
  list: (teamId: string, userId: string, projectId: string, filter?: DeliverableFilter) =>
    [
      ...deliverableKeys.all(teamId, userId),
      'list',
      projectId,
      `${filter?.kind ?? ''}|${filter?.status ?? ''}|${filter?.folder ?? ''}`,
    ] as const,
  one: (teamId: string, userId: string, projectId: string, deliverableId: string) =>
    [...deliverableKeys.all(teamId, userId), 'item', projectId, deliverableId] as const,
  comments: (teamId: string, userId: string, projectId: string, deliverableId: string) =>
    [...deliverableKeys.all(teamId, userId), 'comments', projectId, deliverableId] as const,
  versions: (teamId: string, userId: string, projectId: string, deliverableId: string) =>
    [...deliverableKeys.all(teamId, userId), 'versions', projectId, deliverableId] as const,
  shortcuts: (teamId: string, userId: string) =>
    [...deliverableKeys.all(teamId, userId), 'shortcuts'] as const,
  corrections: (teamId: string, userId: string, projectId: string) =>
    [...deliverableKeys.all(teamId, userId), 'corrections', projectId] as const,
  trash: (teamId: string, userId: string, projectId: string) =>
    [...deliverableKeys.all(teamId, userId), 'trash', projectId] as const,
}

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
  return useCapability(teamId, 'deliverableComments')
}

/** Whether this server keeps versions and a trash for deliverables (MEP-1307); an older one says
 *  no, and a deletion there is for good. */
export function useDeliverableHistoryEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'deliverableHistory')
}

/** Whether this server offers project deliverables (MEP-1296); an older one says no. */
export function useDeliverablesEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'deliverables')
}

/** Whether this server keeps each person's shortcuts to deliverables (MEP-2645). */
export function useDeliverableShortcutsEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'deliverableShortcuts')
}

/** Whether this server keeps the corrections a deliverable still needs (MEP-2646). */
export function useDeliverableCorrectionsEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'deliverableCorrections')
}

export function refreshDeliverables(teamId: string, userId: string, projectId?: string) {
  return queryClient.invalidateQueries({
    queryKey: projectId
      ? [...deliverableKeys.all(teamId, userId), 'list', projectId]
      : deliverableKeys.all(teamId, userId),
  })
}
