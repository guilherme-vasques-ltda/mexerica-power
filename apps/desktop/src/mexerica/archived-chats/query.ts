import {
  CancelledError,
  infiniteQueryOptions,
  queryOptions,
  skipToken,
} from '@tanstack/react-query'

import { parseAtlasError } from '../../api/errors.ts'

import { queryKeys } from '../../lib/query/keys.ts'

import type { AgentConversationsPage } from '../../api'
import type { WindowAgentApi } from '../../api/window-agent'
import type { InfiniteData } from '@tanstack/react-query'

type Read = WindowAgentApi['agentListConversations']
export type ArchivedChatPage = AgentConversationsPage & { accessRevision: number }

export const archivedChatsAccessQuery = (teamId: string, userId: string) =>
  queryOptions<number>({
    queryKey: queryKeys.archivedChatsAccess(teamId, userId),
    queryFn: skipToken,
    enabled: false,
    initialData: 0,
  })

export const archivedChatsQuery = (
  teamId: string,
  userId: string,
  search: string,
  refreshKey: number,
  includeStorage: boolean,
  read: Read,
) => {
  const scope = { queryKey: queryKeys.archivedChats(teamId, userId) }
  const access = archivedChatsAccessQuery(teamId, userId)

  return infiniteQueryOptions({
    queryKey: [...scope.queryKey, search, refreshKey, includeStorage] as const,
    enabled: Boolean(teamId && userId),
    async queryFn({ client, pageParam, signal }): Promise<ArchivedChatPage> {
      if (signal.aborted) throw new CancelledError()
      const revision = () => client.getQueryData(access.queryKey) ?? 0
      const accessRevision = revision()

      try {
        const page = await read(teamId, {
          scope: 'mine',
          sort: 'archived',
          archivedStorage: includeStorage,
          limit: 30,
          search: search || undefined,
          cursor: pageParam,
        })

        if (signal.aborted || revision() !== accessRevision) throw new CancelledError()

        return { ...page, accessRevision }
      } catch (error) {
        const { code } = parseAtlasError(error)

        if (
          (code === 'forbidden' || code === 'team_out_of_scope') &&
          revision() === accessRevision
        ) {
          client.setQueryData(access.queryKey, accessRevision + 1)
          void client.cancelQueries(scope)
          client.setQueriesData<InfiniteData<ArchivedChatPage>>(scope, (data) =>
            data ? { pages: [], pageParams: [] } : undefined,
          )
        }
        throw error
      }
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.hasMore ? (page.nextCursor ?? undefined) : undefined),
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
}
