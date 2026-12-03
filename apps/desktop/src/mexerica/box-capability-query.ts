import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../api'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { queryKeys } from '../lib/query/keys'

const REFRESH_MS = 30_000

export function boxCapabilityQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: queryKeys.boxCapability(userId),
    queryFn: async () => (await api.boxListDevices()).boxAvailable === true,
    staleTime: REFRESH_MS,
    gcTime: 0,
    retry: false,
    refetchInterval: REFRESH_MS,
  })
}

export function useBoxCapability(): boolean | undefined {
  const user = useCurrentUser()
  const query = useQuery(boxCapabilityQuery(user?.id))

  return query.isError ? undefined : query.data
}
