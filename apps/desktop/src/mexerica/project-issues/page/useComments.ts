// Writing, editing and reacting. Each goes with the person's own account.
import { useMutation } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { queryClient } from '../../../lib/query/client'
import { offlineFallback } from '../actions'
import { issuesCall } from '../client'

import { detailKey } from './queries'

import type { IssuePageOperation } from '../../../../shared/mexerica/project-issues/request'
import type { Where } from '../queries'

export function useComments(at: Where, issueId: string) {
  return useMutation(
    {
      mutationFn: ({ op }: { op: IssuePageOperation; failed: string }) =>
        issuesCall<unknown>(at.teamId, { ...op, projectId: at.projectId }),
      onError: (error, { failed }) =>
        toast.apiError(failed, error, { fallback: offlineFallback() }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: detailKey(at, issueId) }),
    },
    queryClient,
  )
}
