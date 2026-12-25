// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import { api } from '../../api'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { hasLifecycleField } from './api'
import { useConversationLifecycleEnabled } from './preference'
import { sharedListing } from './sharedListing'
import { useTaskCompletionSupported } from './taskCompletion'

import type { AgentConversation } from '../../api'
import type { ConversationLifecycleFilter } from './contract'

export function useSidebarLifecycleListing(teamId: string, taskCompletion?: boolean) {
  const lifecyclePref = useConversationLifecycleEnabled()
  const supported = useTaskCompletionSupported()
  const [lifecycleFilter, setLifecycleFilter] = useState<ConversationLifecycleFilter>('active')
  const completion = taskCompletion ?? supported
  // The Inbox badge polls the whole list anyway: this list is taken from it wherever it holds it all.
  const { data: whole, isRefetchError: behind } = useAgentSessions(teamId)
  const shared = useMemo(() => {
    const rows = lifecyclePref && completion ? sharedListing(whole, lifecycleFilter) : undefined

    // Its last read failed: this list tries on its own until the whole one reads again.
    return rows && behind ? { ...rows, complete: false } : rows
  }, [lifecyclePref, completion, whole, behind, lifecycleFilter])
  const own = useAgentSessions(
    teamId,
    lifecyclePref ? lifecycleFilter : undefined,
    completion,
    shared,
  )
  // Not from the cache: an answer of its own still on the way may be older than these.
  const listing = shared?.complete ? { data: shared.rows } : own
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
    listing: listing as {
      data?: AgentConversation[]
      error?: unknown
      refetch?: () => Promise<unknown>
    },
  }
}
