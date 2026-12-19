import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'

import { loopsSupported, readLoops } from './client.ts'

/** Every Loops read is the viewer's own: under the team and the person. */
export const loopKeys = {
  all: (teamId: string, userId: string) => [...queryKeys.team(teamId), 'loops', userId] as const,
  supported: (teamId: string, userId: string) =>
    [...loopKeys.all(teamId, userId), 'supported'] as const,
  list: (teamId: string, userId: string) => [...loopKeys.all(teamId, userId), 'list'] as const,
}

export const loopsSupportedQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: loopKeys.supported(teamId, userId),
    queryFn: () => loopsSupported(teamId),
    enabled: Boolean(teamId && userId),
    staleTime: 300_000,
    retry: false,
  })

export const loopsQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: loopKeys.list(teamId, userId),
    queryFn: () => readLoops(teamId),
    enabled: Boolean(teamId && userId),
    refetchInterval: 60_000,
  })
