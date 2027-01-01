// The one bridge the project areas (deliverables, workflows) call. Failures keep the HTTP status
// and the server code so the page says what happened in words.
import { parseAtlasError } from '../../api/errors.ts'

import type { AnyProjectOperation } from '../../../shared/mexerica/project-folders.ts'
import type { ProjectResponse } from '../projects/contract.ts'

export class ProjectBridgeError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ProjectBridgeError'
    this.status = status
    this.code = code
  }
}

type ProjectsApi = {
  mexericaProjects(team: string, op: AnyProjectOperation): Promise<ProjectResponse>
  mexericaSaveDeliverablesZip?: (
    defaultPath: string,
    bytes: Uint8Array,
  ) => Promise<{ saved: boolean; path?: string }>
}

export function projectsApi(): ProjectsApi {
  const api = window.api as ProjectsApi | undefined

  if (!api || typeof api.mexericaProjects !== 'function')
    throw new ProjectBridgeError('Projects unavailable', 0)

  return api
}

export async function projectRequest(teamId: string, op: AnyProjectOperation): Promise<unknown> {
  const response = await projectsApi().mexericaProjects(teamId, op)

  if (!response.ok) {
    const parsed = parseAtlasError(new Error(response.message))

    throw new ProjectBridgeError(response.message, response.status, parsed.code)
  }

  return response.value
}
