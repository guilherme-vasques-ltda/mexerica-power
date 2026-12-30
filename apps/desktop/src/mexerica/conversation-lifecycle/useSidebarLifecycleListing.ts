// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { api } from '../../api'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { keptChatsQuery } from '../kept-chats/keptChats'
import { useTellOpeningShown } from '../opening/useTellOpeningShown'

import { hasLifecycleField } from './api'
import { newestChatsQuery } from './newestChats'
import { useConversationLifecycleEnabled } from './preference'
import { sharedListing } from './sharedListing'
import { useTaskCompletionPreference } from './taskCompletion'

import type { AgentConversation } from '../../api'
import type { ConversationLifecycleFilter } from './contract'

export function useSidebarLifecycleListing(teamId: string) {
  const lifecyclePref = useConversationLifecycleEnabled()
  const { data: completion, isPending: asking } = useTaskCompletionPreference()
  const supported = completion?.supported === true
  const [lifecycleFilter, setLifecycleFilter] = useState<ConversationLifecycleFilter>('active')
  // The Inbox badge polls the whole list anyway: this list is taken from it wherever it holds it all.
  const { data: whole, isRefetchError: behind, isError: failed } = useAgentSessions(teamId)
  const { data: firstPage } = useQuery(newestChatsQuery(teamId))
  const { data: kept } = useQuery(keptChatsQuery(teamId))
  const newest = firstPage ?? (kept?.length ? kept : undefined)
  const shares = lifecyclePref && (supported || asking)

  useTellOpeningShown(Boolean(newest ?? whole))
  const shared = useMemo(() => {
    const rows = shares ? sharedListing(whole, lifecycleFilter) : undefined

    // Its last read failed: this list tries on its own until the whole one reads again.
    return rows && behind ? { ...rows, complete: false } : rows
  }, [shares, whole, behind, lifecycleFilter])
  const early = lifecyclePref
    ? !whole
      ? sharedListing(newest, lifecycleFilter)?.rows
      : shared?.rows
    : newest
  // One listing reads the pages: this list waits for it, unless it fails or cannot be shared.
  const wait = shares && !whole && (firstPage ? Boolean(early) : !failed)
  const own = useAgentSessions(
    teamId,
    lifecyclePref ? lifecycleFilter : undefined,
    supported,
    shared,
    wait,
  )
  // Not from the cache: an answer of its own still on the way may be older than these.
  const full = shared?.complete ? { data: shared.rows } : own
  // Until it is whole, the newest rows show; none of them here is not an empty list.
  const partial = !full.data && Boolean(early?.length)
  const listing = partial ? { data: early } : full
  const needsProbe = lifecyclePref && listing.data?.length === 0
  const probe = useQuery(
    {
      queryKey: [...queryKeys.agentSessions(teamId), 'lifecycle-probe'],
      queryFn: () =>
        api.agentListConversations(teamId, { limit: 1, archived: 'exclude', sort: 'activity' }),
      enabled: needsProbe,
      staleTime: 30_000,
      retry: false,
    },
    queryClient,
  )
  const lifecycleEnabled =
    lifecyclePref &&
    (hasLifecycleField(listing.data) ||
      (needsProbe && hasLifecycleField(probe.data?.conversations)))

  return {
    lifecycleEnabled,
    lifecycleFilter,
    setLifecycleFilter,
    /** More rows may still come: these are for showing, not for counting or finding none. */
    partial,
    listing: listing as {
      data?: AgentConversation[]
      error?: unknown
      refetch?: () => Promise<unknown>
    },
  }
}
