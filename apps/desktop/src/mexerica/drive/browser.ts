import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { driveBrowserAvailable } from './client'

export const DRIVE_RECHECK_MS = 15_000

const key = (teamId: string, userId: string) =>
  [...queryKeys.team(teamId), 'drive', userId, 'browser'] as const

export function driveAccessRejected(error: unknown) {
  const status = (error as { status?: number } | null)?.status

  return status === 401 || status === 403 || status === 404
}

export function recheckDriveBrowser(teamId: string, userId: string, error: unknown) {
  if (driveAccessRejected(error))
    void queryClient.invalidateQueries({ queryKey: key(teamId, userId) })
}

export function useDriveBrowser(teamId: string, userId: string, enabled = true) {
  const currentUser = useCurrentUser()?.id
  const inScope = enabled && Boolean(teamId && userId && userId === currentUser)
  const check = useQuery(
    {
      queryKey: key(teamId, userId),
      queryFn: () => driveBrowserAvailable(teamId),
      enabled: inScope,
      gcTime: 0,
      staleTime: 0,
      refetchInterval: DRIVE_RECHECK_MS,
      retry: false,
    },
    queryClient,
  )

  return {
    // A check that only failed to arrive takes nothing away: a document may be open for editing.
    available:
      inScope &&
      check.isFetchedAfterMount &&
      check.data === true &&
      !driveAccessRejected(check.error),
    loading: inScope && (check.isPending || (check.isFetching && !check.isFetchedAfterMount)),
    denied: check.data === true && (!inScope || driveAccessRejected(check.error)),
    refetch: check.refetch,
  }
}
