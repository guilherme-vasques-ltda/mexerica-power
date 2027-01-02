// The conversation folders this app sent with a turn, per account (MEP-1305). A round keeps
// copies only of a folder the person picked here; a path the server names is never enough.
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { folderIdentity } from '../../project-workspaces/paths.ts'

import { writePrivate } from './engine.ts'

export type KnownFolder = { path: string; identity: string; at: number }

const MAX = 200

export async function readFolders(file: string): Promise<KnownFolder[]> {
  try {
    const data = JSON.parse(await readFile(file, 'utf8')) as { folders?: unknown }

    return Array.isArray(data.folders)
      ? data.folders.filter(
          (item): item is KnownFolder =>
            typeof item?.path === 'string' &&
            typeof item.identity === 'string' &&
            typeof item.at === 'number',
        )
      : []
  } catch {
    return []
  }
}

/** Remembers a folder as it is now; the most recent first, a bounded list. */
export async function rememberFolder(file: string, folder: string, now = Date.now()) {
  if (!path.isAbsolute(folder)) return
  const { path: canonical, identity } = await folderIdentity(folder)
  const kept = (await readFolders(file)).filter((item) => item.path !== canonical)

  await writePrivate(
    file,
    JSON.stringify({ folders: [{ path: canonical, identity, at: now }, ...kept].slice(0, MAX) }),
  )
}
