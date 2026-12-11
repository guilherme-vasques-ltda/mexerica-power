// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { driveEnabled } from './client'

/** The rail and restored tabs share a single check. Old servers show no Drive controls. */
export function useDriveAvailability() {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-drive-enabled'],
      queryFn: driveEnabled,
      enabled: Boolean(user?.id),
      staleTime: 300_000,
      refetchInterval: 300_000,
      retry: false,
    },
    queryClient,
  )
}

export function useDriveEnabled() {
  const check = useDriveAvailability()

  return !check.isError && check.data === true
}
