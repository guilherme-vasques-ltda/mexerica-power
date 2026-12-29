import { DECISION_ID } from '../../../shared/mexerica/project-decisions'
import { openInApp } from '../../app/workspace/openInApp'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'

export function openDecisionSource(teamId: string, projectId: string, decisionId: string) {
  const filter = `${projectId}/wiki/${decisionId}`

  openInApp(
    pageLocationForNavigation(
      emptyNavigation({ kind: 'team', teamId }, 'team.projects', { filter }),
    ).href,
  )
}

export function decisionSourceOf(filter: string | undefined) {
  const [projectId = '', wiki, decisionId = '', ...rest] = (filter ?? '').split('/')

  if (
    wiki === 'wiki' &&
    !rest.length &&
    DECISION_ID.test(projectId) &&
    (!decisionId || DECISION_ID.test(decisionId))
  )
    return { projectId, decisionId }
}
