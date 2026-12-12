// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { driveEnabled, driveOwnPlace } from './client'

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

/** Whether to say where documents are kept and to offer a computer; an old server never says. */
export function useDriveOwnPlace() {
  const user = useCurrentUser()
  const check = useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-drive-own-place'],
      queryFn: driveOwnPlace,
      enabled: Boolean(user?.id),
      staleTime: 300_000,
      retry: false,
    },
    queryClient,
  )

  return check.data === true
}
