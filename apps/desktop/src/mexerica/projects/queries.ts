import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { listProjects, projectsSupported } from './client'

import type { ServerProject } from './contract'

/** What a person sees of a team's projects depends on who they are: keyed by both. */
export const projectKeys = {
  all: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'mexerica-projects', userId] as const,
  capabilities: (teamId: string, userId: string) =>
    [...projectKeys.all(teamId, userId), 'capabilities'] as const,
  list: (teamId: string, userId: string) => [...projectKeys.all(teamId, userId), 'list'] as const,
}

export const projectCapabilitiesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: projectKeys.capabilities(teamId, userId),
    queryFn: () => projectsSupported(teamId),
    staleTime: 300_000,
    refetchInterval: 300_000,
    retry: false,
  })

export const projectListQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: projectKeys.list(teamId, userId),
    queryFn: () => listProjects(teamId),
    refetchInterval: 120_000,
  })

/**
 * The team's projects this person sees. An old server, a signed-out window or a failed check all
 * read as none, so the Tasks list is the one it always was.
 */
export function useServerProjects(teamId: string | undefined): ServerProject[] {
  const userId = useCurrentUser()?.id ?? ''
  const ready = Boolean(teamId && userId)
  const check = useQuery(
    { ...projectCapabilitiesQuery(teamId ?? '', userId), enabled: ready },
    queryClient,
  )
  const enabled = ready && check.data === true
  const list = useQuery({ ...projectListQuery(teamId ?? '', userId), enabled }, queryClient)

  return enabled ? (list.data ?? []) : []
}

export function useProjectsEnabled(teamId: string | undefined): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const check = useQuery(
    { ...projectCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && check.data === true
}

export function refreshProjects(teamId: string, userId: string) {
  return queryClient.invalidateQueries({ queryKey: projectKeys.all(teamId, userId) })
}
