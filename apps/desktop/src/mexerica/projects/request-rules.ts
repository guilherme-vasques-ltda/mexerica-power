import { queryOptions } from '@tanstack/react-query'

import { ProjectError, request } from './client'
import { projectKeys } from './queries'

import type { HomeOperation } from '../../../shared/mexerica/project-home'

type RuleLine = { text: string } | { changed: true }
type RequestRules = { rules: RuleLine[] } | { available: false }

async function getRules(
  teamId: string,
  operation: Extract<HomeOperation, { kind: 'rulePreview' | 'ruleReceipt' }>,
): Promise<RequestRules> {
  const result = await request(teamId, operation)

  if (typeof result === 'object' && result) {
    if ('available' in result && result.available === false) return { available: false }
    if ('rules' in result && Array.isArray(result.rules)) {
      const rules: RuleLine[] = result.rules.map(
        (line: Partial<{ text: string; changed: true }> | null) => {
          if (typeof line?.text === 'string') return { text: line.text }
          if (line?.changed === true && operation.kind === 'ruleReceipt') return { changed: true }

          throw new ProjectError('Unexpected rule', 0)
        },
      )

      return { rules }
    }
  }

  throw new ProjectError('Unexpected project rules', 0)
}

export const requestRulesQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  sessionId?: string,
) =>
  queryOptions({
    queryKey: [
      ...projectKeys.all(teamId, userId),
      'request-rules',
      projectId,
      sessionId ?? 'preview',
    ],
    queryFn: () =>
      getRules(
        teamId,
        sessionId
          ? { kind: 'ruleReceipt', projectId, sessionId }
          : { kind: 'rulePreview', projectId },
      ),
    staleTime: 0,
    retry: false,
  })
