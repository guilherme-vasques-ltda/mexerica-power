import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { homeSupportsSections, readSections, readStatusSummary } from './client'

import type { SectionsSync } from './sectionsSync'

/** Every home read is the viewer's own: under the team and the person, never shared between them. */
export const homeKeys = {
  all: (teamId: string, userId: string) => [...queryKeys.team(teamId), 'home', userId] as const,
  capabilities: (teamId: string, userId: string) =>
    [...homeKeys.all(teamId, userId), 'capabilities'] as const,
  sections: (teamId: string, userId: string) =>
    [...homeKeys.all(teamId, userId), 'sections'] as const,
  statusSummary: (teamId: string, userId: string) =>
    [...homeKeys.all(teamId, userId), 'statusSummary'] as const,
}

export const homeCapabilitiesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: homeKeys.capabilities(teamId, userId),
    queryFn: () => homeSupportsSections(teamId),
    staleTime: 300_000,
    refetchInterval: 300_000,
    retry: false,
  })

export const statusSummaryQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: homeKeys.statusSummary(teamId, userId),
    queryFn: () => readStatusSummary(teamId),
    // Not kept once the line is gone: another team, another person or a lost team never
    // starts from a count read for an earlier scope.
    gcTime: 0,
    staleTime: 60_000,
    refetchInterval: 300_000,
    refetchOnWindowFocus: true,
    retry: false,
  })

export const sectionsQuery = (
  teamId: string,
  userId: string,
  sync: Pick<SectionsSync, 'receive'>,
) =>
  queryOptions({
    queryKey: homeKeys.sections(teamId, userId),
    queryFn: async () => sync.receive(await readSections(teamId)),
    refetchInterval: 60_000,
  })

/**
 * Whether this team's server keeps Sessions for the signed-in person. Old servers, signed-out
 * windows and failed checks all say no, so the Bots list is the one it always was.
 */
export function useSectionsEnabled(teamId: string | undefined): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const check = useQuery(
    { ...homeCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && !check.isError && check.data === true
}
