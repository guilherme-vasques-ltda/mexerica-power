import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

const OFFER_MS = 5 * 60 * 1000

export function mexericaAiOfferQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['user', userId, 'mexerica-ai-offered'] as const,
    queryFn: () => window.api.mexericaAiOffered(),
    staleTime: OFFER_MS,
    refetchInterval: OFFER_MS,
    retry: false,
    enabled: Boolean(userId),
  })
}

/** Whether the signed-in server offers IA do Mexerica; hidden until it says so. */
export function useMexericaAiOffered(): boolean {
  const user = useCurrentUser()

  return useQuery(mexericaAiOfferQuery(user?.id), queryClient).data === true
}
