// MEP-1018: whether a conversation's project folder exists on this computer, asked before the
// conversation moves here. Only the answer leaves: never the folder's contents.
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

const MAX_PATH = 4096

export async function folderExistsReply(path: unknown): Promise<string> {
  if (
    typeof path !== 'string' ||
    path.length > MAX_PATH ||
    path.includes('\0') ||
    !isAbsolute(path)
  )
    return JSON.stringify({ error: 'invalid_path' })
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

/** The answer to a conversation moving here, or undefined when the request is not about one. */
export function moveFolderReply(request: Record<string, unknown>): Promise<string> | undefined {
  if (request.action === 'folder') return folderExistsReply(request.path)
  if (request.action === 'projectFolder') return projectFolderReply(request)

  return undefined
}
