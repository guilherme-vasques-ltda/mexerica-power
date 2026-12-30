import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { queryKeys } from '../../lib/query/keys'

import type { ApprovalSourceRequest } from '../../../shared/mexerica/approval-source'

function approvalSourceOptions(userId: string, request: ApprovalSourceRequest) {
  return queryOptions({
    queryKey: queryKeys.approvalSource(userId, request),
    queryFn: async ({ signal }) => {
      try {
        const result = await api.agentReadApprovalSource(request)

        signal.throwIfAborted()

        return result
      } catch (error) {
        const { code } = parseAtlasError(error)
        if (code === 'not_found' || code === 'route_not_found' || code === 'wrong_principal')
          return null
        throw error
      }
    },
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchInterval: (query) => (query.state.data === null || query.state.error ? false : 5_000),
  })
}

export function useApprovalSource(userId: string, request: ApprovalSourceRequest) {
  return useQuery(approvalSourceOptions(userId, request))
}
