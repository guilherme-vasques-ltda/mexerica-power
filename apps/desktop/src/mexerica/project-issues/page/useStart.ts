import { useMutation } from '@tanstack/react-query'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { offlineFallback, refreshIssues } from '../actions'
import { issuesCall } from '../client'

import type { Issue, StartedTask } from '../../../../shared/mexerica/project-issues/model'
import type { Where } from '../queries'

export function useStart(at: Where, issue: Issue) {
  return useMutation(
    {
      mutationFn: (start: { id: string; botId: string; request: string; locale: string }) =>
        issuesCall<StartedTask>(at.teamId, {
          kind: 'projectIssueStart',
          projectId: at.projectId,
          issueId: issue.id,
          ...start,
        }),
      onSuccess: ({ existing }) => {
        if (existing) toast.success(t('There is already a Task on this issue'))
        refreshIssues(at)
      },
      onError: (error) =>
        toast.apiError(t('Could not start the Task'), error, { fallback: offlineFallback() }),
    },
    queryClient,
  )
}
