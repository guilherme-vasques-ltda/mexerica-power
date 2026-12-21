import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys'

import { parseTeamDefaultModel } from './teamDefaultModel'

export const teamDefaultModelQuery = (teamId: string, userId?: string) =>
  queryOptions({
    queryKey: queryKeys.teamDefaultModel(teamId, userId),
    queryFn: async () => parseTeamDefaultModel(await window.api.mexericaTeamDefaultModel(teamId)),
  })
