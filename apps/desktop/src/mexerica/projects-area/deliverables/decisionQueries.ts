import { queryOptions } from '@tanstack/react-query'

import { projectRequest } from '../project-bridge'

import { deliverableKeys } from './queries'

import type { DeadlineAlert, DecisionCheck, DecisionOperation } from './decisionContract'

export const decisionCheckQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  noteId: string,
) =>
  queryOptions({
    queryKey: [
      ...deliverableKeys.all(teamId, userId),
      'decision-check',
      projectId,
      noteId,
    ] as const,
    queryFn: async () =>
      (await projectRequest(teamId, {
        kind: 'readDeliveryCheck',
        projectId,
        noteId,
      })) as DecisionCheck,
    // Never keep showing earlier proof during a second attempt after refusal.
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 10_000,
  })

export const saveDecisionCheck = (
  teamId: string,
  input: Omit<Extract<DecisionOperation, { kind: 'saveDeliveryCheck' }>, 'kind'>,
) => projectRequest(teamId, { kind: 'saveDeliveryCheck', ...input })

export const deadlineAlertsQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: [...deliverableKeys.all(teamId, userId), 'deadline-alerts'] as const,
    queryFn: async () =>
      ((await projectRequest(teamId, { kind: 'deadlineAlerts' })) as { items: DeadlineAlert[] })
        .items,
    refetchInterval: 30_000,
    gcTime: 0,
  })
