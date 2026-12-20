import { queryOptions } from '@tanstack/react-query'

import { parseEquivalentModels } from '../../../shared/mexerica/equivalent-models'
import { api } from '../../api'

export const equivalentModelsQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: ['team', teamId, 'equivalent-models', userId] as const,
    queryFn: async () =>
      parseEquivalentModels(await window.api.mexericaReadEquivalentModels(teamId)),
    retry: false,
  })

export const fallbackModelChoicesQuery = (teamId: string, runtimeId: string) =>
  queryOptions({
    queryKey: ['team', teamId, 'fallback-model-choices', runtimeId] as const,
    queryFn: async () => {
      const config = await api.atlasGetRuntimeModelConfig(teamId, runtimeId, {})

      return config.options.find((option) => option.kind === 'model')?.options ?? []
    },
    staleTime: 60_000,
  })
