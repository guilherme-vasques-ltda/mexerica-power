import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { useEngineEnabled } from './useEngineEnabled'

export function useEngineOffer() {
  const user = useCurrentUser()
  const enabled = useEngineEnabled()

  const offer = useQuery(
    {
      queryKey: queryKeys.engineOffer(user?.id),
      queryFn: () => window.api.engineOffer?.() ?? null,
      enabled,
      retry: false,
      staleTime: 15000,
    },
    queryClient,
  )

  return {
    data: !enabled || offer.isError || offer.data === 'unsupported-linux' ? null : offer.data,
    unsupportedLinux: enabled && offer.data === 'unsupported-linux',
    isError: enabled && (offer.isError || offer.data === 'unsupported-linux'),
    isLoading: offer.isLoading,
    refetch: offer.refetch,
  }
}
