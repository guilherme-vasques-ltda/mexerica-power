import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { useEngineEnabled } from '../engine/useEngineEnabled'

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

export function useLegacyAiOffer(enabled: boolean) {
  const user = useCurrentUser()

  return (
    useQuery(
      {
        queryKey: ['user', user?.id, 'mexerica-ai-legacy-offered'],
        queryFn: () => window.api.mexericaAiOffered(),
        enabled: enabled && Boolean(user?.id),
        staleTime: OFFER_MS,
        refetchInterval: OFFER_MS,
        retry: false,
      },
      queryClient,
    ).data === true
  )
}

export function useMexericaAiOffered(): boolean {
  const enabled = useEngineEnabled()
  const models = useMexericaAiModels(enabled)
  const legacy = useLegacyAiOffer(!enabled)

  return enabled ? (models.data?.length ?? 0) > 0 : legacy
}
