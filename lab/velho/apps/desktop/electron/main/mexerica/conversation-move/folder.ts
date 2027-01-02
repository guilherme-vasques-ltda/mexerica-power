// MEP-1018: whether a conversation's project folder exists on this computer, asked before the
// conversation moves here. Only the answer leaves: never the folder's contents.
import { stat } from 'node:fs/promises'
import { isAbsolute, win32 } from 'node:path'

import {
  projectChangesManifest,
  sameAuthorizedProjectFolder,
  uploadProjectChange,
} from './project-changes.ts'
import { isFolderPath, unsentChangesReply } from './unsent.ts'

export async function folderExistsReply(path: unknown): Promise<string> {
  // A folder of a Windows computer is not here: that is an answer, not a bad question.
  if (typeof path === 'string' && win32.isAbsolute(path) && !isAbsolute(path))
    return JSON.stringify({ exists: false })
  if (!isFolderPath(path)) return JSON.stringify({ error: 'invalid_path' })
  const exists = await stat(path).then(
    (entry) => entry.isDirectory(),
    () => false,
  )

  return JSON.stringify({ exists })
}

type ProjectFolderHere = (
  teamId: string,
  projectId: string,
  folder: string,
) => Promise<string | null>

let projectFolderHere: ProjectFolderHere = async () => null

/** Set by the Projects channel on start, so this file never loads Electron's dialog itself. */
export function answerProjectFolders(here: ProjectFolderHere) {
  projectFolderHere = here
}

/**
 * MEP-1314: where a project conversation moving here works on this computer, resolved here: the
 * folder this account chose for the project, or its default one. The server never sends a path.
 */
export async function projectFolderReply(
  request: Record<string, unknown>,
  here?: ProjectFolderHere,
): Promise<string> {
  const { teamId, projectId, folder } = request

  if (typeof teamId !== 'string' || typeof projectId !== 'string' || typeof folder !== 'string')
    return JSON.stringify({ error: 'invalid_project' })
  const path = await (here ?? projectFolderHere)(teamId, projectId, folder).catch(() => null)

  return JSON.stringify({ project: true, path })
}

/** A relative change manifest for the account-linked project folder, never a caller path. */
export async function projectChangesReply(
  request: Record<string, unknown>,
  here?: ProjectFolderHere,
): Promise<string> {
  const { teamId, projectId, folder, activePath } = request

  if (
    typeof teamId !== 'string' ||
    typeof projectId !== 'string' ||
    typeof folder !== 'string' ||
    typeof activePath !== 'string'
  )
    return JSON.stringify({ error: 'invalid_project' })
  try {
    const path = await (here ?? projectFolderHere)(teamId, projectId, folder)

    if (!path) return JSON.stringify({ error: 'project_folder_unavailable' })
    if (!(await sameAuthorizedProjectFolder(path, activePath)))
      return JSON.stringify({ error: 'active_project_mismatch' })

    return JSON.stringify(await projectChangesManifest(path))
  } catch {
    return JSON.stringify({ error: 'project_manifest_unavailable' })
  }
}

/** A server-authorized upload uses identity plus a relative file path, never a caller root. */
export async function projectChangeUploadReply(
  request: Record<string, unknown>,
  here?: ProjectFolderHere,
): Promise<string> {
  const { teamId, projectId, folder, activePath, path, size, sha256, url } = request

  if (
    typeof teamId !== 'string' ||
    typeof projectId !== 'string' ||
    typeof folder !== 'string' ||
    typeof activePath !== 'string' ||
    typeof path !== 'string' ||
    typeof size !== 'number' ||
    typeof sha256 !== 'string' ||
    typeof url !== 'string'
  )
    return JSON.stringify({ error: 'invalid_project' })
  try {
    const root = await (here ?? projectFolderHere)(teamId, projectId, folder)

    if (!root) return JSON.stringify({ error: 'project_folder_unavailable' })
    if (!(await sameAuthorizedProjectFolder(root, activePath)))
      return JSON.stringify({ error: 'active_project_mismatch' })

    return JSON.stringify(await uploadProjectChange({ folder: root, path, size, sha256, url }))
  } catch {
    return JSON.stringify({ error: 'project_file_changed' })
  }
}

/** The answer to a conversation moving here, or undefined when the request is not about one. */
export function moveFolderReply(request: Record<string, unknown>): Promise<string> | undefined {
  if (request.action === 'folder') return folderExistsReply(request.path)
  if (request.action === 'unsentChanges') return unsentChangesReply(request.path)
  if (request.action === 'projectFolder') return projectFolderReply(request)
  if (request.action === 'projectChanges') return projectChangesReply(request)
  if (request.action === 'projectChangeUpload') return projectChangeUploadReply(request)

  return undefined
}
