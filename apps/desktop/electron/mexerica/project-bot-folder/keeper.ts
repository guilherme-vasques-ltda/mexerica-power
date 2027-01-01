import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { authSession } from '../../auth-session.ts'
import { folderIdentity } from '../../project-workspaces/paths.ts'
import { holdsAppData, ownerRef, tooBroad } from '../project-folders-core.ts'
import { appData, picked, projectIdOf } from '../project-folders-store.ts'
import { projectFolderHere } from '../project-folders.ts'

import { standsApart } from './apart.ts'

import type { ProjectFolderGrant, ProjectFolderKeeper } from './transport.ts'

const signedIn = () => {
  const { api, userId } = authSession.context()

  return userId ? { userId, owner: ownerRef(api, userId) } : undefined
}

async function find(grant: ProjectFolderGrant) {
  const owner = signedIn()

  if (owner?.userId !== grant.userId) return
  const root = await projectFolderHere(grant.teamId, projectIdOf(grant.projectId), grant.folder)

  if (root === null) return
  const { path: folder } = await folderIdentity(root)

  if (tooBroad(folder) || (await holdsAppData(folder, appData()))) return
  const apart = await standsApart(folder, grant.apart, picked().read().repos ?? [])

  return apart && signedIn()?.owner === owner.owner ? folder : undefined
}

/**
 * What each conversation was given, in a file the adapters read beside the list of picked folders
 * (local-runtime/mexerica/linked-repos.mjs). Nothing is left from the last time the app ran.
 */
export function projectBotFolders(): ProjectFolderKeeper {
  const file = path.join(appData(), 'mexerica-project-bots.json')
  const bots = new Map<string, { owner: string; root: string }>()
  const save = () => {
    try {
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      writeFileSync(`${file}.new`, JSON.stringify({ bots: Object.fromEntries(bots) }), {
        mode: 0o600,
      })
      renameSync(`${file}.new`, file)
    } catch {
      // Without the file nobody has a folder; one that cannot be removed either stops the message.
      rmSync(file, { force: true })
    }
  }

  rmSync(file, { force: true })

  return {
    find,
    keep: (conversation, root) => {
      const owner = signedIn()?.owner

      if (conversation && root && owner) bots.set(conversation, { owner, root })
      else if (!conversation && bots.size > 0) bots.clear()
      else if (!conversation || !bots.delete(conversation)) return
      save()
    },
  }
}
