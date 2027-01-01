import { useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

export const usePagesList = (userId: string | undefined) =>
  useQuery(
    {
      queryKey: queryKeys.pages(userId),
      queryFn: () => window.api.mexericaPages({ kind: 'list' }),
      enabled: Boolean(userId),
      retry: false,
    },
    queryClient,
  )
