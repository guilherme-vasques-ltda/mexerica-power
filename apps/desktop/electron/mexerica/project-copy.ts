// Before a message to a project's conversation (MEP-2716): the copy its Agents may read on this
// computer is made from the repositories the project gives them and this person has here. Only a
// folder that is a checkout of that repository counts.
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { agentAccount } from '../agent/http.ts'

import { refreshCopy } from './project-copy-core.ts'
import { appData, keyFor } from './project-folders-store.ts'
import { projectFolderHere, serverProjects } from './project-folders.ts'
import { folderName, isCheckoutOf } from './project-repos/linked.ts'

import type { CopySource } from './project-copy-core.ts'

async function checkouts(
  root: string,
  repos: { fullName: string; useWithBots?: boolean }[],
): Promise<CopySource[]> {
  const found: CopySource[] = []

  for (const repo of repos) {
    const name = folderName(repo.fullName)
    const folder = await realpath(path.join(root, name)).catch(() => null)

    if (repo.useWithBots === false || !folder) continue
    if (await isCheckoutOf(folder, repo.fullName)) found.push({ name, path: folder })
  }

  return found
}

export async function prepareProjectCopy(teamId: string, projectId: string) {
  const key = await keyFor(teamId, projectId)
  const listed = await serverProjects(teamId, await agentAccount())
  const project = listed.find((one) => one.id === projectId)
  const root = project && (await projectFolderHere(teamId, projectId, project.folder))
  const sources = project && root ? await checkouts(root, project.repos) : []

  await refreshCopy(appData(), key, sources)
}
