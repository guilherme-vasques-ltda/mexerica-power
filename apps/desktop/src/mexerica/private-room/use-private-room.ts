import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import type { PrivateCapabilities } from './contract'

const CAPABILITIES_MS = 5 * 60 * 1000

/** What the server announces; hidden until it offers mexerica-private. */
export function usePrivateCapabilities(): PrivateCapabilities {
  const user = useCurrentUser()
  const query = useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-private-capabilities'] as const,
      queryFn: () => window.api.mexericaPrivateCapabilities(),
      staleTime: CAPABILITIES_MS,
      refetchInterval: CAPABILITIES_MS,
      retry: false,
      enabled: Boolean(user?.id),
    },
    queryClient,
  )

  return query.data ?? { privateRooms: false }
}
