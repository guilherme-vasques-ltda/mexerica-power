import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys'

export const autoCompactionQuery = (teamId: string, userId: string, model?: string) =>
  queryOptions({
    queryKey: queryKeys.autoCompaction(teamId, userId, model),
    queryFn: () => window.api.mexericaReadAutoCompaction(teamId, model),
  })
