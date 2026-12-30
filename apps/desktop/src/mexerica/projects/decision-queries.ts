import { queryOptions } from '@tanstack/react-query'

import { queryClient, retryRead } from '../../lib/query/client'

import { ProjectError, request } from './client'
import { projectKeys } from './queries'

import type {
  DecisionDetail,
  DecisionPreview,
  DecisionProposal,
  DecisionRef,
} from '../../../shared/mexerica/project-decisions'

export type DecisionScope = { teamId: string; userId: string; projectId: string }

const retryDecision = (failures: number, error: unknown) =>
  !(error instanceof ProjectError && error.status > 0) && retryRead(failures, error)

/** Whether the server said this person may not see it; a failure without that answer may pass. */
export const decisionRefused = (error: unknown) =>
  error instanceof ProjectError && (error.status === 403 || error.status === 404)

export const decisionKey = ({ teamId, userId, projectId }: DecisionScope) =>
  [...projectKeys.all(teamId, userId), 'decisions', projectId] as const

// Project memory and the decision explorer show the same records.
export function refreshProjectWiki(scope: DecisionScope) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: decisionKey(scope) }),
    queryClient.invalidateQueries({
      queryKey: [...projectKeys.all(scope.teamId, scope.userId), 'notes', scope.projectId],
    }),
  ])
}

export const decisionListQuery = (scope: DecisionScope) =>
  queryOptions({
    queryKey: [...decisionKey(scope), 'list'] as const,
    queryFn: async () =>
      (
        (await request(scope.teamId, {
          kind: 'decisions',
          projectId: scope.projectId,
        })) as { items: DecisionRef[] }
      ).items,
    enabled: Boolean(scope.teamId && scope.userId && scope.projectId),
    retry: retryDecision,
    refetchOnWindowFocus: 'always',
  })

export const decisionQuery = (scope: DecisionScope, decisionId: string, history: boolean) =>
  queryOptions({
    queryKey: [...decisionKey(scope), decisionId, history] as const,
    queryFn: async () =>
      (await request(scope.teamId, {
        kind: 'decision',
        projectId: scope.projectId,
        decisionId,
        history,
      })) as DecisionDetail,
    enabled: Boolean(scope.teamId && scope.userId && scope.projectId && decisionId),
    retry: retryDecision,
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
    gcTime: 0,
  })

export const previewDecision = (scope: DecisionScope, proposal: DecisionProposal) =>
  request(scope.teamId, {
    kind: 'decisionPreview',
    projectId: scope.projectId,
    proposal,
  }) as Promise<DecisionPreview>

export async function confirmDecision(
  scope: DecisionScope,
  proposal: DecisionProposal,
  receipt: string,
) {
  try {
    return (await request(scope.teamId, {
      kind: 'decisionConfirm',
      projectId: scope.projectId,
      proposal,
      receipt,
    })) as DecisionPreview
  } catch (error) {
    if (error instanceof ProjectError && error.status === 409)
      return previewDecision(scope, proposal)
    throw error
  }
}
