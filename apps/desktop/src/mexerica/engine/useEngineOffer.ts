import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

export function useEngineOffer() {
  const user = useCurrentUser()

  const offer = useQuery(
    {
      queryKey: queryKeys.engineOffer(user?.id),
      queryFn: () => window.api.engineOffer?.() ?? null,
      enabled: Boolean(user?.id),
      retry: false,
      staleTime: 15000,
    },
    queryClient,
  )

  return {
    data: offer.data === 'unsupported-linux' ? null : offer.data,
    unsupportedLinux: offer.data === 'unsupported-linux',
    isError: offer.isError || offer.data === 'unsupported-linux',
    isLoading: offer.isLoading,
    refetch: offer.refetch,
  }
}
