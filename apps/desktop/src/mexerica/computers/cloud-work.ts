import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { ProjectError, request } from '../projects/client'

export type CloudAvailability = { hoursLeft: number } & (
  { available: true } | { available: false; reason: 'off' | 'no_plan' | 'no_hours' | 'busy' }
)

type CloudWorkStatus = {
  availability: CloudAvailability
  work: { sessionId: string; title: string; online: boolean }[]
}

export function parseCloudWorkStatus(value: unknown): CloudWorkStatus {
  const status = value as {
    availability?: { available?: unknown; hoursLeft?: unknown; reason?: unknown }
    work?: unknown
  } | null
  const availability = status?.availability

  if (
    !status ||
    !availability ||
    typeof availability.available !== 'boolean' ||
    typeof availability.hoursLeft !== 'number' ||
    !Number.isFinite(availability.hoursLeft) ||
    availability.hoursLeft < 0 ||
    (!availability.available &&
      (typeof availability.reason !== 'string' ||
        !['off', 'no_plan', 'no_hours', 'busy'].includes(availability.reason))) ||
    !Array.isArray(status.work) ||
    status.work.some(
      (row) =>
        typeof row?.sessionId !== 'string' ||
        typeof row.title !== 'string' ||
        typeof row.online !== 'boolean',
    )
  )
    throw new Error('Unexpected cloud work status')

  return status as CloudWorkStatus
}

async function cloudWorkStatus(teamId: string, projectId?: string) {
  try {
    return parseCloudWorkStatus(await request(teamId, { kind: 'cloudWorkStatus', projectId }))
  } catch (error) {
    if (error instanceof ProjectError && error.status === 404) return null
    throw error
  }
}

const cloudWorkQuery = (teamId: string, userId: string, projectId?: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(teamId), 'cloud-work-status', userId, projectId] as const,
    queryFn: () => cloudWorkStatus(teamId, projectId),
    enabled: Boolean(teamId && userId),
    refetchInterval: 30_000,
  })

export function useCloudWorkStatus(teamId: string, projectId?: string) {
  const userId = useCurrentUser()?.id ?? ''

  return useQuery(cloudWorkQuery(teamId, userId, projectId), queryClient)
}
