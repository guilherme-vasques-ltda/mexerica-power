import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import type { TaskOperation, TaskResult, TaskScope } from './contract'

export const POLL_MS = 30_000

export async function sharedTaskCall(scope: TaskScope, op: TaskOperation): Promise<TaskResult> {
  try {
    return await window.api.mexericaSharedTasks(scope, op)
  } catch {
    return { ok: false, status: 0 }
  }
}

export function useSharedTaskScope(teamId?: string) {
  const userId = useCurrentUser()?.id
  const [epoch, setEpoch] = useState<number | null>(null)

  useEffect(() => {
    if (!window.api?.mexericaSharedTaskEpoch) return
    let mounted = true
    const accept = (next: number | null) => {
      if (mounted && next !== null) setEpoch((current) => Math.max(next, current ?? next))
    }
    const stop = window.api.onMexericaSharedTaskScope(accept)

    void window.api.mexericaSharedTaskEpoch().then(accept, () => undefined)

    return () => {
      mounted = false
      stop()
    }
  }, [])

  return useMemo(
    () => (teamId && userId && epoch !== null ? { teamId, userId, epoch } : null),
    [teamId, userId, epoch],
  )
}

export function useSharedTaskCapability(scope: TaskScope | null, pageOpen = false) {
  return useQuery(
    {
      queryKey: ['mexerica-shared-tasks-capability', scope],
      queryFn: async () => {
        if (!scope) return null
        const response = await sharedTaskCall(scope, { kind: 'capability' })

        if (!response.ok) return null
        const value = response.value as {
          version?: unknown
          read?: unknown
          write?: unknown
          teamName?: unknown
        } | null

        return value?.version === 1 && value.read === true && typeof value.teamName === 'string'
          ? { write: value.write === true, teamName: value.teamName }
          : null
      },
      enabled: Boolean(scope),
      staleTime: 0,
      gcTime: 0,
      retry: false,
      refetchInterval: (query) => (pageOpen && query.state.data ? POLL_MS : false),
      refetchOnWindowFocus: 'always',
      refetchOnReconnect: 'always',
    },
    queryClient,
  )
}
