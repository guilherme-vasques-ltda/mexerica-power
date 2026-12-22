import { useQuery } from '@tanstack/react-query'

import { parseModelCatalog } from '../../../shared/mexerica/model-catalog'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { indexCatalog } from './match'

import type { CatalogIndex } from './match'

const HOUR_MS = 60 * 60 * 1000

/** The server's public model catalog, or null while there is none: then nothing is marked. */
export function useModelCatalog(teamId: string | undefined): CatalogIndex | null {
  const { data } = useQuery(
    {
      queryKey: queryKeys.modelCatalog(teamId ?? ''),
      queryFn: async () => {
        const models = parseModelCatalog(await window.api.mexericaModelCatalog(teamId ?? ''))

        return models.length > 0 ? indexCatalog(models) : null
      },
      enabled: Boolean(teamId && window.api && 'mexericaModelCatalog' in window.api),
      staleTime: HOUR_MS,
      retry: false,
    },
    queryClient,
  )

  return data ?? null
}
