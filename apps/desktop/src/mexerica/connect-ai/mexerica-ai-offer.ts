import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

const OFFER_MS = 5 * 60 * 1000

export function mexericaAiOfferQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['user', userId, 'mexerica-ai-offered'] as const,
    queryFn: () => (userId ? window.api.mexericaAiModels(userId) : Promise.resolve([])),
    staleTime: OFFER_MS,
    refetchInterval: OFFER_MS,
    retry: false,
    enabled: Boolean(userId),
  })
}

export function useMexericaAiModels(enabled = true) {
  const user = useCurrentUser()

  return useQuery(mexericaAiOfferQuery(enabled ? user?.id : undefined), queryClient)
}
