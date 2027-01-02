import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { capabilityPollMs } from '../capability-pace'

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

/** The server gave no usable answer: no connection, timeout, throttling or an error. */
export const unreachable = (status: number) =>
  status === 0 || status === 408 || status === 429 || status >= 500

const known: Feature[] = [
  'details',
  'repeat',
  'archive',
  'weekPlan',
  'blocks',
  'completionNotices',
  'meetingTasks',
]

export const taskKeys = {
  all: ({ server, userId, teamId }: TaskScope) =>
    [...queryKeys.team(teamId), 'personal-tasks', server, userId] as const,
  capability: (scope: TaskScope) => [...taskKeys.all(scope), 'capability'] as const,
  meetingLinks: (scope: TaskScope, id: string) =>
    [...taskKeys.all(scope), 'meeting-links', id] as const,
}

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

export function usePersonalTasksCapability(scope: TaskScope, enabled = true) {
  return useQuery(
    {
      queryKey: taskKeys.capability(scope),
      queryFn: async () => {
        const result = await request(scope, { kind: 'capability' })

        if (result.ok) return capability(result.value)
        if (unreachable(result.status)) throw new Error('Personal tasks unavailable')

        return null
      },
      enabled: enabled && Boolean(scope.server && scope.userId && scope.teamId),
      staleTime: 0,
      gcTime: 0,
      refetchInterval: capabilityPollMs,
      retry: false,
    },
    queryClient,
  )
}

export function usePersonalTasksEnabled(teamId: string, userId: string): boolean {
  return usePersonalTasksCapability(taskScope(teamId, userId)).data != null
}

export function newOperation(command: Command): Operation {
  return { ...command, opId: `${String(Date.now())}-${crypto.randomUUID()}` }
}
