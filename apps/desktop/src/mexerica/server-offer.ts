import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../hooks/useCurrentUser'
import { queryClient } from '../lib/query/client'

const OFFER_MS = 5 * 60 * 1000

/** What the server announces to the signed-in person under `name`; undefined until it answers. */
export function useServerOffer<T>(name: string, read: () => Promise<T>, enabled: boolean) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: ['user', user?.id, name] as const,
      queryFn: read,
      staleTime: OFFER_MS,
      refetchInterval: OFFER_MS,
      retry: false,
      enabled: enabled && Boolean(user?.id),
    },
    queryClient,
  ).data
}
