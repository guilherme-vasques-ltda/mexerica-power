// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import { driveEnabled, driveFoldersEnabled, driveMoveEnabled, driveOwnPlace } from './client'

/** The rail and restored tabs share a single check. Old servers show no Drive controls. */
export function useDriveAvailability(enabled = true) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-drive-enabled'],
      queryFn: driveEnabled,
      enabled: enabled && Boolean(user?.id),
      staleTime: 300_000,
      refetchInterval: 300_000,
      retry: false,
    },
    queryClient,
  )
}

/** Old servers cannot move documents, so the move controls stay hidden. */
export function useDriveMove() {
  const user = useCurrentUser()
  const check = useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-drive-move'],
      queryFn: driveMoveEnabled,
      enabled: Boolean(user?.id),
      staleTime: 300_000,
      retry: false,
    },
    queryClient,
  )

  return check.data === true
}

/** An older server knows no empty folders, so nothing that makes or changes one is shown. */
export function useDriveFolders(enabled = true) {
  const user = useCurrentUser()
  const check = useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-drive-folders'],
      queryFn: driveFoldersEnabled,
      enabled: enabled && Boolean(user?.id),
      staleTime: 300_000,
      retry: false,
    },
    queryClient,
  )

  return enabled && check.data === true
}

export function useDriveEnabled(enabled = true) {
  const check = useDriveAvailability(enabled)

  return enabled && !check.isError && check.data === true
}

/** Whether to say where documents are kept and to offer a computer; an old server never says. */
export function useDriveOwnPlace(enabled = true) {
  const user = useCurrentUser()
  const check = useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-drive-own-place'],
      queryFn: driveOwnPlace,
      enabled: enabled && Boolean(user?.id),
      staleTime: 300_000,
      retry: false,
    },
    queryClient,
  )

  return enabled && check.data === true
}
