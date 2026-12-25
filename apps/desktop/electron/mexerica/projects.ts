import { isFolderOperation } from '../../shared/mexerica/project-folders.ts'
import { homeRequest, isHomeOperation } from '../../shared/mexerica/project-home.ts'
import {
  isWorkflowsOperation,
  workflowsRequest,
} from '../../shared/mexerica/project-workflows/request.ts'
import { areaRequest, isAreaOperation } from '../../src/mexerica/projects/area-contract.ts'
import { projectRequest } from '../../src/mexerica/projects/contract.ts'
import {
  deliverablesRequest,
  isDeliverablesOperation,
} from '../../src/mexerica/projects-area/deliverables/contract.ts'
import { accountGone } from '../account-request.ts'
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { atlasErrorInfo, buildAtlasError } from '../atlas/error.ts'
import { AccountChangedError } from '../auth-session.ts'
import { answerProjectFolders } from '../main/mexerica/conversation-move/folder.ts'

import { defaultProjectFolder } from './project-folders-core.ts'
import { privateOperation } from './project-notes/private-notes.ts'

import type { AnyProjectOperation } from '../../shared/mexerica/project-folders.ts'
import type { ProjectResponse } from '../../src/mexerica/projects/contract.ts'

/** Where a project's default folder is on this computer: under its home, never anywhere else. */
export const localProjectFolder = defaultProjectFolder

/**
 * The message of a failure no server put in words. Its code gives it a text in the app's language.
 * Only the end of the account aborts a request here (a timeout has its own name), and for that the
 * window stays quiet.
 */
function unworded(error: unknown): string {
  const own = String(error)

  if (accountGone(error) || own.startsWith('AbortError')) return String(new AccountChangedError())
  // As `backendFailure` words it, or the time running out halfway through an answer.
  const lost = error instanceof AtlasHttpError || /backend request failed|^TimeoutError/u.test(own)

  return buildAtlasError('Projects unavailable', lost ? 'projects_unreachable' : 'projects_failed')
    .message
}

/**
 * One project operation as the signed-in account. The status comes back as data: Electron drops it
 * from a thrown IPC error, and the renderer needs 404 (old server), 403 and 409.
 */
export async function runProjects(
  teamId: string,
  op: AnyProjectOperation,
): Promise<ProjectResponse> {
  try {
    // Loaded on use: it reaches Electron's dialog and this computer's identity.
    if (isFolderOperation(op))
      return await (await import('./project-folders.ts')).runFolders(teamId, op)
    const own = await privateOperation(teamId, op)

    if (own) return own
    let request

    if (isWorkflowsOperation(op)) request = workflowsRequest(teamId, op)
    else if (isDeliverablesOperation(op)) request = deliverablesRequest(teamId, op)
    else if (isAreaOperation(op)) request = areaRequest(teamId, op)
    else if (isHomeOperation(op)) request = homeRequest(teamId, op)
    else request = projectRequest(teamId, op)
    const { method, path: route, body } = request
    const account = await agentAccount()

    return { ok: true, value: await callJson(method, route, body, 30_000, account) }
  } catch (error) {
    if (error instanceof AtlasHttpError)
      return {
        ok: false,
        status: error.status,
        // A proxy in front of a stopped server answers a page, with no code.
        message: !error.code && error.status >= 500 ? unworded(error) : error.message,
        ...(error.code ? { code: error.code } : {}),
      }
    // A refusal main or the Vault wrote for the person (no device, key elsewhere, changed key).
    if (error instanceof Error && atlasErrorInfo(error).code)
      return { ok: false, status: 0, message: error.message }

    return { ok: false, status: 0, message: unworded(error) }
  }
}

answerProjectFolders(async (teamId, projectId, folder) =>
  (await import('./project-folders.ts')).projectFolderHere(teamId, projectId, folder),
)

export const projectChannels = {
  'mexerica:projects': (_e: unknown, teamId: string, op: AnyProjectOperation) =>
    runProjects(teamId, op),
}
