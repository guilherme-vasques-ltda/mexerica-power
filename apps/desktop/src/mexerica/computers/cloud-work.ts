import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { ProjectError, request } from '../projects/client'

export type CloudAvailability = { hoursLeft: number } & (
  { available: true } | { available: false; reason: 'off' | 'no_plan' | 'no_hours' | 'busy' }
)

const WORK_STATES = ['starting', 'online', 'offline', 'unknown', 'failed'] as const

export type CloudWorkRow = {
  sessionId: string
  title: string
  online: boolean
  state?: (typeof WORK_STATES)[number]
}

type CloudWorkStatus = {
  availability: CloudAvailability
  canSend?: true
  work: CloudWorkRow[]
}

export function parseCloudWorkStatus(value: unknown): CloudWorkStatus {
  const status = value as {
    availability?: { available?: unknown; hoursLeft?: unknown; reason?: unknown }
    canSend?: unknown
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
    (status.canSend !== undefined && status.canSend !== true) ||
    (!availability.available &&
      (typeof availability.reason !== 'string' ||
        !['off', 'no_plan', 'no_hours', 'busy'].includes(availability.reason))) ||
    !Array.isArray(status.work) ||
    status.work.some(
      (row) =>
        typeof row?.sessionId !== 'string' ||
        typeof row.title !== 'string' ||
        typeof row.online !== 'boolean' ||
        (row.state !== undefined && !WORK_STATES.includes(row.state)),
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

export const cloudWorkKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'cloud-work-status'] as const

const cloudWorkQuery = (teamId: string, userId: string, projectId?: string) =>
  queryOptions({
    queryKey: [...cloudWorkKey(teamId), userId, projectId] as const,
    queryFn: () => cloudWorkStatus(teamId, projectId),
    enabled: Boolean(teamId && userId),
    refetchInterval: 30_000,
  })

export function useCloudWorkStatus(teamId: string, projectId?: string) {
  const userId = useCurrentUser()?.id ?? ''

  return useQuery(cloudWorkQuery(teamId, userId, projectId), queryClient)
}
