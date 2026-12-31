// Project Wiki queries, keyed by team, account and project.
import { queryOptions, useQuery } from '@tanstack/react-query'

import { queryClient, retryRead } from '../../../lib/query/client.ts'
import { useCapability, projectKeys } from '../../projects/queries.ts'
import { ProjectBridgeError } from '../project-bridge.ts'

import { listWikiVersions, readWiki, readWikiVersion } from './client.ts'

import type {
  WikiAnswer,
  WikiVersionSummary,
  WikiVersions,
} from '../../../../shared/mexerica/project-wiki.ts'

export const wikiKeys = {
  all: (teamId: string, userId: string, projectId: string) =>
    [...projectKeys.all(teamId, userId), 'wiki', projectId] as const,
  doc: (teamId: string, userId: string, projectId: string) =>
    [...wikiKeys.all(teamId, userId, projectId), 'doc'] as const,
  versions: (teamId: string, userId: string, projectId: string) =>
    [...wikiKeys.all(teamId, userId, projectId), 'versions'] as const,
  version: (teamId: string, userId: string, projectId: string, revision: number) =>
    [...wikiKeys.all(teamId, userId, projectId), 'version', revision] as const,
}

const retryWiki = (failures: number, error: unknown) =>
  !(error instanceof ProjectBridgeError && error.status > 0) && retryRead(failures, error)

/** Being written now, or about to be for the first time; waiting work can take hours. */
const active = (page: WikiAnswer | undefined) =>
  page?.state === 'running' || Boolean(page?.pending && !page.waiting && page.revision === 0)

export const wikiQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: wikiKeys.doc(teamId, userId, projectId),
    queryFn: () => readWiki(teamId, projectId),
    enabled: Boolean(teamId && userId && projectId),
    retry: retryWiki,
    refetchInterval: (query) => (active(query.state.data) ? 3_000 : 60_000),
  })

export const wikiVersionsQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: wikiKeys.versions(teamId, userId, projectId),
    queryFn: () => listWikiVersions(teamId, projectId),
    enabled: Boolean(teamId && userId && projectId),
    retry: retryWiki,
    refetchInterval: 60_000,
  })

export const wikiVersionQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  revision: number,
  enabled: boolean,
) =>
  queryOptions({
    queryKey: wikiKeys.version(teamId, userId, projectId, revision),
    queryFn: () => readWikiVersion(teamId, projectId, revision),
    enabled: enabled && Boolean(teamId && userId && projectId),
    retry: retryWiki,
    gcTime: 0,
  })

export function useProjectWikiPagesEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'projectWikiPages')
}

export function useWikiData(teamId: string, userId: string, projectId: string) {
  const page = useQuery(wikiQuery(teamId, userId, projectId), queryClient)
  const versions = useQuery(wikiVersionsQuery(teamId, userId, projectId), queryClient)

  return { page, versions }
}

export type WikiQuery = ReturnType<typeof useWikiData>
export type { WikiAnswer, WikiVersionSummary, WikiVersions }
