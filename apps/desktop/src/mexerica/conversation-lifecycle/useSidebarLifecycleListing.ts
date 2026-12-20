// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { hasLifecycleField } from './api'
import { useConversationLifecycleEnabled } from './preference'
import { useTaskCompletionSupported } from './taskCompletion'

import type { AgentConversation } from '../../api'
import type { ConversationLifecycleFilter } from './contract'

export function useSidebarLifecycleListing(teamId: string, taskCompletion?: boolean) {
  const lifecyclePref = useConversationLifecycleEnabled()
  const supported = useTaskCompletionSupported()
  const [lifecycleFilter, setLifecycleFilter] = useState<ConversationLifecycleFilter>('active')
  const listing = useAgentSessions(
    teamId,
    lifecyclePref ? lifecycleFilter : undefined,
    taskCompletion ?? supported,
  )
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
