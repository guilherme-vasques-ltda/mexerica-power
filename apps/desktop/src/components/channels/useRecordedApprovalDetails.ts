// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

export function useRecordedApprovalDetails(teamId: string, sessionId: string, waitId?: string) {
  return useQuery(
    {
      queryKey: queryKeys.approvalDetails(teamId, sessionId, waitId),
      queryFn: () => api.agentNativeCuaSummary(sessionId, waitId!, teamId),
      enabled: Boolean(waitId),
      gcTime: 0,
    },
    queryClient,
  )
}
