// Calls for a project's Linear issues. The team comes with each call and the answers keep the
// server's status and code, so the screen says what happened.
import { parseAtlasError } from '../../api/errors'
import { ProjectBridgeError } from '../projects-area/project-bridge'

import type { IssuesOperation } from '../../../shared/mexerica/project-issues/request'

export async function issuesCall<T>(teamId: string, op: IssuesOperation): Promise<T> {
  const response = await window.api.mexericaProjects(teamId, op)

  if (!response.ok)
    throw new ProjectBridgeError(
      response.message,
      response.status,
      response.code ?? parseAtlasError(new Error(response.message)).code,
    )

  return response.value as T
}
