import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'

import type { Command, Feature, Operation, Reply, Request, TaskScope } from './contract'

export function taskScope(teamId: string, userId: string): TaskScope {
  return { teamId, userId, server: window.api?.apiUrlSync?.() ?? '' }
}

export async function request(scope: TaskScope, operation: Request): Promise<Reply> {
  if (!scope.server || !scope.userId || !scope.teamId || !window.api?.mexericaPersonalTasks)
    return { ok: false, status: 404 }
  try {
    return await window.api.mexericaPersonalTasks(scope, operation)
  } catch {
    return { ok: false, status: 0 }
  }
}

const known: Feature[] = ['details', 'repeat', 'archive', 'blocks', 'completionNotices']

export function capability(
  value: unknown,
): { teamName?: string; features: ReadonlySet<Feature> } | null {
  if (!value || typeof value !== 'object') return null
  const flags = value as {
    personalTasks?: unknown
    version?: unknown
    teamName?: unknown
    features?: unknown
  }

  if (flags.personalTasks !== true || flags.version !== 1) return null
  const offered = Array.isArray(flags.features) ? flags.features : []

  return {
    teamName: typeof flags.teamName === 'string' ? flags.teamName : undefined,
    features: new Set(known.filter((feature) => offered.includes(feature))),
  }
}

export function usePersonalTasksEnabled(teamId: string, userId: string): boolean {
  const scope = taskScope(teamId, userId)
  const query = useQuery(
    {
      queryKey: ['mexerica-personal-tasks-capability', scope.server, userId, teamId],
      queryFn: async () => {
        const result = await request(scope, { kind: 'capability' })

        return result.ok && capability(result.value) !== null
      },
      enabled: Boolean(scope.server && userId && teamId),
      staleTime: 0,
      gcTime: 0,
      refetchInterval: 30_000,
      retry: false,
    },
    queryClient,
  )

  return query.data === true
}

export function newOperation(command: Command): Operation {
  return { ...command, opId: `${String(Date.now())}-${crypto.randomUUID()}` }
}
