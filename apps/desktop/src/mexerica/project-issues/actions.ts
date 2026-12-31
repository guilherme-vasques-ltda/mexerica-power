// Changes to issues. They show at once and go back, with Linear's own reason, when it says no.
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { issuesCall } from './client'
import { issueKeys } from './queries'

import type {
  Issue,
  IssueChanges,
  IssueDetail,
  IssueDraft,
  IssuePage,
} from '../../../shared/mexerica/project-issues/model'
import type { IssuesOperation } from '../../../shared/mexerica/project-issues/request'
import type { Where } from './queries'
import type { InfiniteData } from '@tanstack/react-query'

export const offlineFallback = () => t('Check your connection and try again.')

function replaceEverywhere(at: Where, issue: Issue) {
  queryClient.setQueriesData<InfiniteData<IssueDetail>>(
    { queryKey: [...issueKeys.details(at), issue.id] },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({ ...page, issue: { ...page.issue, ...issue } })),
      },
  )
  const swap = (page: IssuePage) => ({
    ...page,
    issues: page.issues.map((each) => (each.id === issue.id ? issue : each)),
  })

  for (const queryKey of [issueKeys.lists(at), issueKeys.children(at)])
    queryClient.setQueriesData<InfiniteData<IssuePage>>(
      { queryKey },
      (data) => data && { ...data, pages: data.pages.map(swap) },
    )
}

export function refreshIssues(at: Where) {
  void queryClient.invalidateQueries({ queryKey: issueKeys.lists(at) })
  void queryClient.invalidateQueries({ queryKey: issueKeys.children(at) })
  void queryClient.invalidateQueries({ queryKey: issueKeys.tasks(at) })
  void queryClient.invalidateQueries({ queryKey: issueKeys.details(at) })
}

type Change = { issue: Issue; changes: IssueChanges; shown: Partial<Issue> }

export function useUpdateIssue(at: Where) {
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const mark = (id: string, on: boolean) =>
    setSaving((ids) => {
      const next = new Set(ids)

      if (on) next.add(id)
      else next.delete(id)

      return next
    })
  const mutation = useMutation(
    {
      mutationFn: ({ issue, changes }: Change) =>
        issuesCall<{ issue: Issue }>(at.teamId, {
          kind: 'projectIssueUpdate',
          projectId: at.projectId,
          issueId: issue.id,
          changes,
        }),
      onMutate: async ({ issue, shown }: Change) => {
        await queryClient.cancelQueries({ queryKey: issueKeys.all(at) })
        mark(issue.id, true)
        replaceEverywhere(at, { ...issue, ...shown })
      },
      onSuccess: (answer) => replaceEverywhere(at, answer.issue),
      onError: (error, { issue }) => {
        replaceEverywhere(at, issue)
        toast.apiError(t('Linear did not save {id}', { id: issue.identifier }), error, {
          fallback: offlineFallback(),
        })
      },
      onSettled: (_answer, _error, { issue }) => {
        mark(issue.id, false)
        refreshIssues(at)
      },
    },
    queryClient,
  )

  return {
    update: (change: Change) => mutation.mutate(change),
    /** Resolves to whether Linear kept it, for what must not be lost when it did not. */
    save: (change: Change) =>
      mutation.mutateAsync(change).then(
        () => true,
        () => false,
      ),
    saving,
  }
}

export function useCreateIssue(at: Where) {
  return useMutation(
    {
      mutationFn: (draft: IssueDraft) =>
        issuesCall<{ issue: Issue }>(at.teamId, {
          kind: 'projectIssueCreate',
          projectId: at.projectId,
          draft,
        }),
      onSuccess: ({ issue }) => {
        toast.success(t('{id} created', { id: issue.identifier }))
        refreshIssues(at)
      },
      onError: (error) =>
        toast.apiError(t('Could not create the issue'), error, { fallback: offlineFallback() }),
    },
    queryClient,
  )
}

/** Any other change: the link, the switches, a person's yes and a Task's issue. */
export function useIssueChange(at: Where) {
  return useMutation(
    {
      mutationFn: ({ op }: { op: IssuesOperation; failed: string }) =>
        issuesCall<unknown>(at.teamId, op),
      onError: (error, { failed }) =>
        toast.apiError(failed, error, { fallback: offlineFallback() }),
      onSettled: () => queryClient.invalidateQueries({ queryKey: issueKeys.all(at) }),
    },
    queryClient,
  )
}
