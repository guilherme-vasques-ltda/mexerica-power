// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { isNetworkError } from '../../../api/errors'
import { triggerQuery } from '../../../mexerica/trigger-editor/queries'

import type { AgentTrigger } from '../../../api/agent-trigger-types'

/** The trigger as it is now: read on mount and whenever the window regains focus. */
export function useTrigger(triggerId: string | null, teamId: string | undefined) {
  const client = useQueryClient()
  const options = triggerQuery(teamId ?? '', triggerId ?? '')
  const query = useQuery({
    ...options,
    enabled: Boolean(triggerId),
    refetchOnWindowFocus: 'always',
  })
  const missing = query.isError && !isNetworkError(query.error)

  return {
    trigger: missing ? null : query.data,
    missing,
    reload: query.refetch,
    setTrigger: (next: AgentTrigger) => client.setQueryData(options.queryKey, next),
  }
}
