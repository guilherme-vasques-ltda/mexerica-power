import { openInApp } from '../../app/workspace/openInApp'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'

const PAGE = 'settings'
const NEW = 'new'

/** Where a project's page sits under Projects: settings/new, or settings/<id> to edit one. */
export const projectPageFilter = (projectId?: string) => `${PAGE}/${projectId ?? NEW}`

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

/** Leaves a project's page for the Projects area, or for Tasks where the area is off. */
export const leaveProjectPage = (teamId: string, toArea: boolean) =>
  go(teamId, toArea ? 'team.projects' : 'team.agent')
