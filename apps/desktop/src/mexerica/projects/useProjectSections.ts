// Which sections of a project's page this server has (MEP-1314).
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'
import { hasComputer } from '../computer/here'

import { PROJECT_SECTIONS } from './project-sections'
import { projectCapabilitiesQuery } from './queries'

import type { ProjectSection } from './project-sections'

/** The sections this server has, in the order of the list. */
export function useSections(teamId: string): ProjectSection[] {
  const userId = useCurrentUser()?.id ?? ''
  const check = useQuery(
    { ...projectCapabilitiesQuery(teamId, userId), enabled: Boolean(teamId && userId) },
    queryClient,
  )

  return PROJECT_SECTIONS.filter(
    (section) =>
      (section.id !== 'folders' || hasComputer()) &&
      (!section.needs || check.data?.[section.needs]),
  )
}

/** Whether this server keeps a folder per computer, so the page names the default one. */
export const useFolderSection = (teamId: string) =>
  useSections(teamId).some((section) => section.id === 'folders')
