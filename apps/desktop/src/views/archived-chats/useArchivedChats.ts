import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo } from 'react'

import { api } from '../../api'
import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { botOfChannel } from '../../components/channels/botChannel'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { announceChatUnarchived } from '../../lib/chatArchiveEvents'
import { queryKeys } from '../../lib/query/keys'
import { archivedChatsAccessQuery, archivedChatsQuery } from '../../mexerica/archived-chats/query'

import { archivedRows } from './archivedChatsList'

import type { AgentConversation } from '../../api'
import type { ArchivedChatPage } from '../../mexerica/archived-chats/query'
import type { InfiniteData } from '@tanstack/react-query'

export function useArchivedChats({
  teamId,
  userId,
  filter,
  includeStorage = false,
  refreshKey = 0,
  onLoading,
}: {
  teamId: string
  userId: string
  filter: string
  includeStorage?: boolean
  refreshKey?: number
  onLoading?: (loading: boolean) => void
}) {
  const client = useQueryClient()
  const search = useDebouncedValue(filter, 250)
  const { data: accessRevision = 0 } = useQuery(archivedChatsAccessQuery(teamId, userId))
  const query = useInfiniteQuery(
    archivedChatsQuery(
      teamId,
      userId,
      search,
      refreshKey,
      includeStorage,
      api.agentListConversations,
    ),
  )
  const { data, isPending, isError, isFetchNextPageError, isFetching, fetchNextPage, refetch } =
    query
  const pages = useMemo(
    () => data?.pages.filter((page) => page.accessRevision === accessRevision) ?? [],
    [data, accessRevision],
  )
  const rows = useMemo(() => archivedRows(pages, userId), [pages, userId])
  const accessDenied = accessRevision > 0 && pages.length === 0
  const loading = isPending && !accessDenied

  useEffect(() => {
    onLoading?.(loading)
  }, [loading, onLoading])

  useEffect(() => {
    if (isError) toast.apiError(t('Could not load archived Bots and tasks'), query.error)
  }, [isError, query.error])

  const restore = useMutation({
    mutationFn: async (conversation: AgentConversation) => {
      const { sessionId } = conversation
      const ids = [
        sessionId,
        ...rows.flatMap(({ conversation: linked }) =>
          botOfChannel(conversation) === linked.sessionId || botOfChannel(linked) === sessionId
            ? [linked.sessionId]
            : [],
        ),
      ]

      await Promise.all(ids.map((id) => api.agentSetConversationArchived(id, false, teamId)))

      return ids
    },
    async onSuccess(ids, conversation) {
      const archiveQueries = { queryKey: queryKeys.archivedChats(teamId, userId) }

      await client.cancelQueries(archiveQueries)
      client.setQueriesData<InfiniteData<ArchivedChatPage>>(
        archiveQueries,
        (prev) =>
          prev && {
            ...prev,
            pages: prev.pages.map((page) => ({
              ...page,
              conversations: page.conversations.filter((row) => !ids.includes(row.sessionId)),
            })),
          },
      )
      ids.forEach(announceChatUnarchived)
      const name = conversation.title || conversation.firstMessage || t('Untitled task')
      const bot = isBotRow(conversation)

      toast.success(
        bot ? t('Bot unarchived') : t('Task unarchived'),
        bot ? t('"{name}" is back in Bots.', { name }) : t('"{name}" is back in Tasks.', { name }),
      )
    },
    onError(err, conversation) {
      toast.apiError(
        isBotRow(conversation) ? t('Could not unarchive Bot') : t('Could not unarchive task'),
        err,
      )
    },
  })

  const loadMore = useCallback(async () => {
    if (isFetching || accessDenied) return
    await fetchNextPage({ cancelRefetch: false })
  }, [isFetching, accessDenied, fetchNextPage])
  const reload = useCallback(() => {
    if (teamId && userId) void refetch()
  }, [refetch, teamId, userId])

  return {
    items: rows.map(({ conversation }) => conversation),
    rows,
    loading,
    failed: accessDenied || isError,
    reload,
    loadingMore: query.isFetchingNextPage,
    pageFailed: isFetchNextPageError,
    hasMore: !accessDenied && query.hasNextPage,
    search,
    restoring: restore.isPending,
    loadMore,
    unarchive: restore.mutate,
  }
}
