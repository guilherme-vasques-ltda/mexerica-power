import { useQuery } from '@tanstack/react-query'

import { agentSessionsQuery } from '../../components/sidebar/agentSessions.ts'
import { queryClient } from '../../lib/query/client.ts'

/** The team's conversations, shared with the sidebar's listing; undefined until read. */
export function useTeamConversations(teamId: string | undefined, active: boolean) {
  const available =
    typeof window !== 'undefined' &&
    typeof (window.api as { agentListConversations?: unknown } | undefined)
      ?.agentListConversations === 'function'
  const query = useQuery(
    { ...agentSessionsQuery(teamId ?? ''), enabled: active && Boolean(teamId) && available },
    queryClient,
  )

  return query.data
}
