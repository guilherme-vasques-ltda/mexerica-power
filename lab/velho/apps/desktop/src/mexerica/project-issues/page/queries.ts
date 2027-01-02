import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'

import { issuesCall } from '../client'
import { issueKeys, live } from '../queries'

import type { IssueDetail, Named } from '../../../../shared/mexerica/project-issues/model'
import type { Where } from '../queries'

type Cursors = { commentsAfter?: string; historyAfter?: string }

const NEWEST: Cursors = {}

export const detailKey = (at: Where, issueId: string) => [...issueKeys.details(at), issueId]

/** An issue with its activity; each page brings older comments and history. */
export const detailQuery = (at: Where, issueId: string) =>
  infiniteQueryOptions({
    queryKey: detailKey(at, issueId),
    queryFn: ({ pageParam }) =>
      issuesCall<IssueDetail>(at.teamId, {
        kind: 'projectIssue',
        projectId: at.projectId,
        issueId,
        ...pageParam,
      }),
    initialPageParam: NEWEST,
    getNextPageParam: ({ comments, history }) =>
      comments.nextCursor || history.nextCursor
        ? {
            commentsAfter: comments.nextCursor ?? undefined,
            historyAfter: history.nextCursor ?? undefined,
          }
        : undefined,
    ...live,
  })

export const botsQuery = (at: Where) =>
  queryOptions({
    queryKey: [...issueKeys.all(at), 'bots'],
    queryFn: () =>
      issuesCall<{ bots: Named[] }>(at.teamId, {
        kind: 'projectIssueBots',
        projectId: at.projectId,
      }),
  })

/** Each thing once: an older page may repeat what the newest one already has. */
export const byId = <T extends { id: string }>(lists: T[][]) => [
  ...new Map(lists.flat().map((each) => [each.id, each])).values(),
]
