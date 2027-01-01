import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys'

import { issuesCall } from './client'

import type {
  IssueMeta,
  IssuePage,
  IssueTask,
  LinkState,
  ListFilter,
} from '../../../shared/mexerica/project-issues/model'

/** Where the reads happen. What comes back is what this person's Linear account shows. */
export type Where = { teamId: string; userId: string; projectId: string }

export const issueKeys = {
  all: ({ teamId, userId, projectId }: Where) =>
    [...queryKeys.team(teamId), 'project-issues', userId, projectId] as const,
  link: (at: Where) => [...issueKeys.all(at), 'link'] as const,
  meta: (at: Where) => [...issueKeys.all(at), 'meta'] as const,
  lists: (at: Where) => [...issueKeys.all(at), 'list'] as const,
  list: (at: Where, filter: ListFilter) => [...issueKeys.lists(at), filter] as const,
  children: (at: Where) => [...issueKeys.all(at), 'children'] as const,
  tasks: (at: Where) => [...issueKeys.all(at), 'tasks'] as const,
  details: (at: Where) => [...issueKeys.all(at), 'detail'] as const,
}

/** Every 30 s, and only while the person is looking. */
const whileLooking = () =>
  document.visibilityState === 'visible' && document.hasFocus() ? 30_000 : false

export const live = { refetchInterval: whileLooking, refetchOnWindowFocus: 'always' as const }

export const linkQuery = (at: Where) =>
  queryOptions({
    queryKey: issueKeys.link(at),
    queryFn: () =>
      issuesCall<LinkState>(at.teamId, { kind: 'projectIssueLink', projectId: at.projectId }),
    ...live,
  })

/** The server answers ten teams at a time. */
const META_PAGES = 10

async function readMeta({ teamId, projectId }: Where): Promise<IssueMeta> {
  const read = (after?: string) =>
    issuesCall<IssueMeta>(teamId, { kind: 'projectIssueMeta', projectId, after })
  let meta = await read()

  for (let page = 1; meta.nextCursor && page < META_PAGES; page++) {
    const next = await read(meta.nextCursor)

    meta = { ...next, teams: [...meta.teams, ...next.teams] }
  }

  return meta
}

export const metaQuery = (at: Where) =>
  queryOptions({ queryKey: issueKeys.meta(at), queryFn: () => readMeta(at), staleTime: 300_000 })

export const issuesQuery = (at: Where, filter: ListFilter) =>
  infiniteQueryOptions({
    queryKey: issueKeys.list(at, filter),
    queryFn: ({ pageParam }) =>
      issuesCall<IssuePage>(at.teamId, {
        kind: 'projectIssues',
        projectId: at.projectId,
        filter,
        after: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    ...live,
  })

export const childrenQuery = (at: Where, issueId: string) =>
  infiniteQueryOptions({
    queryKey: [...issueKeys.children(at), issueId],
    queryFn: ({ pageParam }) =>
      issuesCall<IssuePage>(at.teamId, {
        kind: 'projectIssueChildren',
        projectId: at.projectId,
        issueId,
        after: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    ...live,
  })

export const tasksQuery = (at: Where) =>
  queryOptions({
    queryKey: issueKeys.tasks(at),
    queryFn: () =>
      issuesCall<{ tasks: IssueTask[] }>(at.teamId, {
        kind: 'projectIssueTasks',
        projectId: at.projectId,
      }),
    ...live,
  })
