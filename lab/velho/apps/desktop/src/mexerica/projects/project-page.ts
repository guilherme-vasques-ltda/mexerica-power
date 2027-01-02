import { openInApp } from '../../app/workspace/openInApp'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { driveFolderFilter } from '../drive/contract'
import { driveLinkFilter } from '../drive/links'
import { projectPlaceFilter } from '../projects-area/home/address'

const PAGE = 'settings'
const NEW = 'new'

/** Where a project's page sits under Projects: settings/new, or settings/<id> to edit one. */
export const projectPageFilter = (projectId?: string) => `${PAGE}/${projectId ?? NEW}`

/** The page that lists every project to manage it (MEP-1293) sits at settings itself. */
export const PROJECT_LIST_FILTER = PAGE

export const isProjectListPage = (filter: string | undefined) => filter === PROJECT_LIST_FILTER

/** The project page an address under Projects asks for, if it asks for one. */
export function projectPageOf(filter: string | undefined): { projectId?: string } | null {
  const [page, id] = (filter ?? '').split('/')

  if (page !== PAGE || !id) return null

  return id === NEW ? {} : { projectId: id }
}

function go(teamId: string, active: string, filter?: string) {
  openInApp(
    pageLocationForNavigation(
      emptyNavigation({ kind: 'team', teamId }, active, filter ? { filter } : {}),
    ).href,
  )
}

/** Opens the page of a new project, or of one to change, in the main area. */
export const openProjectPage = (teamId: string, projectId?: string) =>
  go(teamId, 'team.projects', projectPageFilter(projectId))

export const openProjectConversation = (teamId: string, projectId: string) =>
  go(teamId, 'team.projects', projectId)

/** Opens a project's Trabalhos screen, or one of its Trabalhos when the conversation is named. */
export const openProjectWork = (teamId: string, projectId: string, sessionId?: string) =>
  go(
    teamId,
    'team.projects',
    projectPlaceFilter(projectId, { screen: 'work', ...(sessionId ? { sessionId } : {}) }),
  )

/** Opens a project's folder in Drive, which checks the person's own access: the team's, or their own. */
export const openProjectDriveFolder = (teamId: string, path: string, ownerId?: string) =>
  go(
    teamId,
    'team.drive',
    ownerId
      ? driveLinkFilter({ type: 'folder', target: { scope: 'personal' }, path }, ownerId, true)
      : driveFolderFilter(path),
  )

/** Opens the list of every project to manage. */
export const openProjectList = (teamId: string) => go(teamId, 'team.projects', PROJECT_LIST_FILTER)

/**
 * Leaves a project's page: for the management list where the server has it, else for the
 * Projects area, or Tasks where the area is off.
 */
export const leaveProjectPage = (teamId: string, toArea: boolean, toList = false) =>
  toList ? openProjectList(teamId) : go(teamId, toArea ? 'team.projects' : 'team.agent')
