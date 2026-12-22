// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { useRefreshKey, useTabPollMs } from '../../lib/query/tabQuery'
import { useResetOnKey } from '../useResetOnKey'

import { PAGE_SIZE } from './memoriesShared'
import { removeMemory } from './memoryQueries'

import type { LoadState, MenuState } from './memoriesShared'
import type { Freshness } from '../../mexerica/memory-center/ReviewBar'
import type { AgentMemoryPage, AgentMemoryItem, AgentMemoryScope } from '../../api'
import type { InfiniteData } from '@tanstack/react-query'

type ListArgs = {
  userId: string
  scope: AgentMemoryScope
  teamId: string
  refreshKey: number
  onLoading?: (loading: boolean) => void
}

export function useMemoriesList({ teamId, userId, scope, refreshKey, onLoading }: ListArgs) {
  const [stateFilter, setStateFilter] = useState<'live' | 'removed'>('live')
  const [freshness, setFreshness] = useState<Freshness | null>(null)
  // Each picked memory with the revision the person saw when picking it.
  const [checked, setChecked] = useState(new Map<string, number>())
  const checkedIds = useMemo(() => new Set(checked.keys()), [checked])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedMemory, setSelectedMemory] = useState<AgentMemoryItem | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [menu, setMenu] = useState<MenuState | null>(null)
  // One shared removal dialog (menu + detail pane). The optional reason shows
  // in the Removed view and the non-resurrection gate echoes it to the agent.
  const [confirmDelete, setConfirmDelete] = useState<AgentMemoryItem | null>(null)
  const [deleteReason, setDeleteReason] = useState('')
  const detailRequestRef = useRef(0)

  useResetOnKey(`${scope}|${teamId}|${stateFilter}`, () => {
    setSelectedId(null)
    setSelectedMemory(null)
    setDetailLoading(false)
    setMenu(null)
    setConfirmDelete(null)
    setDeleteReason('')
  })
  useResetOnKey(`${scope}|${teamId}|${stateFilter}`, () => setFreshness(null))
  // What the list shows: each view has its own pages and its own selection.
  const view = freshness ?? stateFilter

  useResetOnKey(`${scope}|${teamId}|${view}`, () => setChecked(new Map()))
  useEffect(() => {
    detailRequestRef.current += 1
  }, [scope, teamId, stateFilter])

  const listState = stateFilter === 'removed' ? ('removed' as const) : undefined
  const client = useQueryClient()
  const queryKey = [...queryKeys.memories(teamId, scope, view), userId]
  const pollMs = useTabPollMs()
  const pages = useInfiniteQuery({
    queryKey,
    networkMode: 'always',
    gcTime: 0,
    staleTime: 0,
    retry: false,
    queryFn: ({ pageParam }) =>
      api.agentListMemories(pageParam, PAGE_SIZE, teamId, scope, listState, freshness ?? undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? (last.nextCursor ?? undefined) : undefined),
    // Paged past page one, a poll would read every page again: only the first page polls.
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) > 1 ? false : pollMs),
  })
  const state = loadState(pages)

  useRefreshKey(pages, refreshKey, onLoading, t('Refresh failed'))

  const setCheckedIds = (ids: Set<string>) => {
    const memories = state.kind === 'ready' ? state.memories : []
    const shown = new Map(memories.map(({ id, governance }) => [id, governance?.revision ?? 0]))

    setChecked((old) => new Map([...ids].map((id) => [id, old.get(id) ?? shown.get(id) ?? 0])))
  }

  /** A memory removed or restored leaves this list at once. */
  const removeFromList = useCallback(
    (id: string) => removeMemory(client, { teamId, userId }, scope, view, id),
    [client, teamId, scope, view, userId],
  )
  const { refetch, fetchNextPage } = pages
  const reload = useCallback(async () => {
    await refetch()
  }, [refetch])
  const loadMore = useCallback(async () => {
    const result = await fetchNextPage()

    if (result.isError) toast.apiError(t('Failed to load more'), result.error)
  }, [fetchNextPage])
  // A memory gone from the list (removed elsewhere) is no longer shown as selected.
  const listed = state.kind === 'ready' && state.memories.some((memory) => memory.id === selectedId)
  const { isActive } = useWorkspaceTab()

  return {
    stateFilter,
    setStateFilter,
    freshness,
    setFreshness,
    checked,
    checkedIds,
    setCheckedIds,
    state,
    selectedId: listed ? selectedId : null,
    setSelectedId,
    selectedMemory: listed ? selectedMemory : null,
    setSelectedMemory,
    detailLoading,
    setDetailLoading,
    menu,
    setMenu,
    loadingMore: pages.isFetchingNextPage,
    loadMore,
    removeFromList,
    confirmDelete,
    setConfirmDelete,
    deleteReason,
    setDeleteReason,
    detailRequestRef,
    reload,
    isActive,
  }
}

function loadState({
  data,
  error,
}: {
  data?: InfiniteData<AgentMemoryPage>
  error: Error | null
}): LoadState {
  if (!data || error) return error ? { kind: 'error', message: error.message } : { kind: 'loading' }
  const last = data.pages.at(-1)
  const enabled = data.pages.every((page) => page.enabled)

  return {
    kind: 'ready',
    enabled,
    memories: enabled ? data.pages.flatMap((page) => page.memories) : [],
    nextCursor: last?.nextCursor ?? null,
    hasMore: last?.hasMore ?? false,
  }
}
