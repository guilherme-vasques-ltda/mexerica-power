import { realpath } from 'node:fs/promises'
import { resolve, sep } from 'node:path'

import { agentConversations } from '@/lib/agent/db/shared'

export type ResolvePath = (path: string) => Promise<string>

/**
 * Where a folder really is: symlinks resolved when it exists here, else the absolute path. The server
 * resolves what it can see; a folder on another computer is compared by its normalized path.
 */
export const realFolder: ResolvePath = async (path) => {
  const absolute = resolve(path)

  try {
    return await realpath(absolute)
  } catch {
    return absolute
  }
}

const key = (path: string) => (path.endsWith(sep) ? path : `${path}${sep}`)

/** Whether one folder is, contains or sits inside the other. */
export const foldersOverlap = (a: string, b: string): boolean =>
  key(a).startsWith(key(b)) || key(b).startsWith(key(a))

/** The sessions whose working folder overlaps this one, other than the Bot itself and its own sub-agents. */
export async function overlappingFolders(
  botSessionId: string,
  teamId: string,
  folder: string,
  real: ResolvePath = realFolder,
): Promise<string[]> {
  const mine = await real(folder)
  const others = await agentConversations()
    .find(
      { teamId, workspace: { $exists: true }, sessionId: { $ne: botSessionId } },
      { projection: { sessionId: 1, workspace: 1, parentSessionId: 1 } },
    )
    .toArray()
  const clashes: string[] = []

  for (const other of others) {
    if (other.parentSessionId === botSessionId || !other.workspace) continue
    if (foldersOverlap(mine, await real(other.workspace.path))) clashes.push(other.sessionId)
  }

  return clashes
}
