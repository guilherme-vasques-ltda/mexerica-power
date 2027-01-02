import { isFolderOperation } from '../../shared/mexerica/project-folders.ts'
import { agentsRequest, isAgentsOperation } from '../../shared/mexerica/project-agents.ts'
import { homeRequest, isHomeOperation } from '../../shared/mexerica/project-home.ts'
import { isIssuesOperation, issuesRequest } from '../../shared/mexerica/project-issues/request.ts'
import { isTalkOperation, talkRequest } from '../../shared/mexerica/project-talk.ts'
import { isVaultOperation, vaultRequest } from '../../shared/mexerica/project-vault.ts'
import { isWikiOperation, wikiRequest } from '../../shared/mexerica/project-wiki.ts'
import { isWritesOperation } from '../../shared/mexerica/project-writes.ts'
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
import { agentAccount, AtlasHttpError, callJson } from '../agent/http.ts'
import { atlasErrorInfo } from '../atlas/error.ts'
import { answerProjectFolders } from '../main/mexerica/conversation-move/folder.ts'

import { failureText } from './failure-text.ts'
import { cancelSplit, isSplitCancel, splitAware } from './issue-split.ts'
import { defaultProjectFolder } from './project-folders-core.ts'
import { privateOperation } from './project-notes/private-notes.ts'

import type { AnyProjectOperation } from '../../shared/mexerica/project-folders.ts'
import type { ProjectResponse } from '../../src/mexerica/projects/contract.ts'

/** Where a project's default folder is on this computer: under its home, never anywhere else. */
export const localProjectFolder = defaultProjectFolder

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
    if (isSplitCancel(op)) {
      cancelSplit(op)

      return { ok: true, value: null }
    }
    if (isWritesOperation(op))
      return { ok: true, value: await (await import('./project-writes.ts')).runWrites(teamId, op) }
    // Without the copy the answer just has no files, so the message goes all the same.
    if (op.kind === 'askProjectTalk') {
      const copy = await import('./project-copy.ts')

      if (!(await copy.prepareProjectCopy(teamId, op.projectId))) op = { ...op, noFiles: true }
    }
    const own = isIssuesOperation(op) ? null : await privateOperation(teamId, op)

    if (own) return own
    let request

    if (isWorkflowsOperation(op)) request = workflowsRequest(teamId, op)
    else if (isDeliverablesOperation(op)) request = deliverablesRequest(teamId, op)
    else if (isAreaOperation(op)) request = areaRequest(teamId, op)
    else if (isHomeOperation(op)) request = homeRequest(teamId, op)
    else if (isAgentsOperation(op)) request = agentsRequest(teamId, op)
    else if (isTalkOperation(op)) request = talkRequest(teamId, op)
    else if (isVaultOperation(op)) request = vaultRequest(teamId, op)
    else if (isWikiOperation(op)) request = wikiRequest(teamId, op)
    else if (isIssuesOperation(op)) request = issuesRequest(teamId, op)
    else request = projectRequest(teamId, op)
    const { method, path: route, body } = request
    const account = await agentAccount()

    const value = await splitAware(op, (timeout, cancel) =>
      callJson(method, route, body, timeout, account, cancel),
    )

    return { ok: true, value }
  } catch (error) {
    if (error instanceof AtlasHttpError)
      return {
        ok: false,
        status: error.status,
        message: failureText(error, 'Projects unavailable'),
        ...(error.code ? { code: error.code } : {}),
      }
    // A refusal main or the Vault wrote for the person (no device, key elsewhere, changed key).
    if (error instanceof Error && atlasErrorInfo(error).code)
      return { ok: false, status: 0, message: error.message }

    return { ok: false, status: 0, message: failureText(error, 'Projects unavailable') }
  }
}

answerProjectFolders(async (teamId, projectId, folder) =>
  (await import('./project-folders.ts')).projectFolderHere(teamId, projectId, folder),
)

export const projectChannels = {
  'mexerica:projects': (_e: unknown, teamId: string, op: AnyProjectOperation) =>
    runProjects(teamId, op),
}
