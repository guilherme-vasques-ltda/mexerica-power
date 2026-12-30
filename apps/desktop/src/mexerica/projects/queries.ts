import { queryOptions, useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import {
  listNotes,
  listPrivateDevices,
  listPrivateNotes,
  listProjects,
  projectCapabilities,
} from './client'
import { openProjectBot } from './home-client'

import type { ProjectCapabilities } from './client'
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
    queryFn: () => projectCapabilities(teamId),
    staleTime: 300_000,
    refetchInterval: 300_000,
    retry: false,
  })

/**
 * One thing this team's server announces. An older server and a signed-out window say no, and so
 * does a check that never got an answer; one that fails later keeps the last answer.
 */
export function useCapability(teamId: string | undefined, key: keyof ProjectCapabilities): boolean {
  const userId = useCurrentUser()?.id ?? ''
  const check = useQuery(
    { ...projectCapabilitiesQuery(teamId ?? '', userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return Boolean(teamId && userId) && check.data?.[key] === true
}

export const projectListQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: projectKeys.list(teamId, userId),
    queryFn: () => listProjects(teamId),
    refetchInterval: 120_000,
  })

/** No answer yet and none on the way: it is not known what the server has. */
const neverRead = (query: { data: unknown; isError: boolean; isPaused: boolean }) =>
  !query.data && (query.isError || query.isPaused)

/**
 * The team's projects this person sees. An old server, a signed-out window or a failed check all
 * read as none, so the Tasks list is the one it always was.
 */
export function useProjectCatalog(teamId: string | undefined) {
  const userId = useCurrentUser()?.id ?? ''
  const ready = Boolean(teamId && userId)
  const check = useQuery(
    { ...projectCapabilitiesQuery(teamId ?? '', userId), enabled: ready },
    queryClient,
  )
  const enabled = ready && check.data?.projects === true
  const list = useQuery({ ...projectListQuery(teamId ?? '', userId), enabled }, queryClient)

  return {
    projects: enabled ? (list.data ?? []) : [],
    loading: check.isLoading || list.isLoading,
    failed: ready && (neverRead(check) || (enabled && neverRead(list))),
    retry: () => void (check.data ? list : check).refetch(),
    complete: enabled && list.isSuccess && !list.isPlaceholderData,
  }
}

export type ProjectCatalog = ReturnType<typeof useProjectCatalog>

export function useServerProjects(teamId: string | undefined): ServerProject[] {
  return useProjectCatalog(teamId).projects
}

/** One of the team's projects, and whether the list that holds it is still on its way. */
export function useServerProject(teamId: string, projectId: string) {
  const { projects, loading } = useProjectCatalog(teamId)

  return { project: projects.find((item) => item.id === projectId), loading }
}

export function useProjectsEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'projects')
}

export function useProjectCategoriesEnabled(teamId: string): boolean {
  return useCapability(teamId, 'categories')
}

/** Whether a project may point to a folder of the team's Drive; an older server says no. */
export function useProjectDriveFolderEnabled(teamId: string): boolean {
  return useCapability(teamId, 'driveFolder')
}

/** Whether this server keeps project notes (MEP-501); an older one or the flag off says no. */
export function useProjectNotesEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'notes')
}

/** Whether this server keeps "só eu" notes sealed on the author's devices. */
export function usePrivateNotesEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'privateNotes')
}

export const privateNotesQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: [...projectKeys.all(teamId, userId), 'notes', projectId, 'private'] as const,
    queryFn: () => listPrivateNotes(teamId, projectId),
  })

export const privateDevicesQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: [...projectKeys.all(teamId, userId), 'private-devices'] as const,
    queryFn: () => listPrivateDevices(teamId),
  })

export const projectNotesQuery = (
  teamId: string,
  userId: string,
  projectId: string,
  state: 'active' | 'forgotten',
) =>
  queryOptions({
    queryKey: [...projectKeys.all(teamId, userId), 'notes', projectId, state] as const,
    queryFn: () => listNotes(teamId, projectId, state),
    gcTime: 0,
    refetchInterval: 30000,
    retry: false,
  })

export function refreshProjects(teamId: string, userId: string) {
  return queryClient.invalidateQueries({ queryKey: projectKeys.all(teamId, userId) })
}

/** Whether this server has the Projects area (MEP-620); an older one or the flag off says no. */
export function useProjectsAreaEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'area')
}

/** Whether each project opens on its own Bot here (MEP-1974); an older server says no. */
export function useProjectBotEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'bot')
}

/** Whether this server keeps a project's rules (MEP-1974); an older one says no. */
export function useProjectRulesEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'rules')
}

/** The project's own Bot. Asking again answers the same one, so it is read once and kept. */
export const projectBotQuery = (teamId: string, userId: string, projectId: string) =>
  queryOptions({
    queryKey: [...projectKeys.all(teamId, userId), 'bot', projectId] as const,
    queryFn: () => openProjectBot(teamId, projectId, locale),
    staleTime: Infinity,
    retry: false,
  })

/** Whether this server has the page that manages projects (MEP-1293); an older one says no. */
export function useProjectManagementEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'management')
}

/** The team's projects for the management page, with its own loading and failure. */
export function useManagedProjects(teamId: string) {
  const userId = useCurrentUser()?.id ?? ''
  const list = useQuery(
    { ...projectListQuery(teamId, userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return {
    projects: list.data ?? [],
    loading: list.isPending,
    failed: list.isError,
    retry: () => void list.refetch(),
  }
}

/** Whether this server keeps a repository linked while Bots stop getting it. */
export function useReposForBotsEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'reposForBots')
}

/** Whether this server keeps each computer's folder states for a project (MEP-1314). */
export function useProjectFoldersEnabled(teamId: string | undefined): boolean {
  return useCapability(teamId, 'folders')
}
