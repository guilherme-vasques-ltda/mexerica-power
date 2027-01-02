// The app's side of an Agent's prepared changes (MEP-2716). Only the app's own screen calls this:
// no Agent, tool or server can say yes for the person.
import { homedir } from 'node:os'

import { shell } from 'electron'

import { projectCheckouts } from './project-copy.ts'
import { appData, keyFor } from './project-folders-store.ts'
import * as core from './project-writes-core.ts'

import type { ProjectWritesOperation } from '../../shared/mexerica/project-writes.ts'

const shown = (folder: string) =>
  folder.startsWith(homedir()) ? `~${folder.slice(homedir().length)}` : folder

export async function runWrites(teamId: string, op: ProjectWritesOperation): Promise<unknown> {
  const key = await keyFor(teamId, op.projectId)
  const data = appData()

  if (op.kind === 'projectWrites') return core.listWrites(data, key, op.messageIds)
  if (op.kind === 'saveProjectWrites') return core.saveWrites(data, key, op.messageId, op.chosen)
  if (op.kind === 'refuseProjectWrites') return core.refuseWrites(data, key, op.messageId)
  if (op.kind === 'openProjectCopy') {
    const folder = await core.savedFolder(data, key)

    // A folder, opened in the file manager: nothing in it is run.
    return folder ? shell.openPath(folder) : ''
  }
  const sources = await projectCheckouts(teamId, op.projectId)

  if (op.kind === 'bringProjectFiles') return core.bringFiles(data, key, sources, op.chosen)

  return {
    files: await core.bringList(data, key, sources),
    folders: Object.fromEntries(sources.map((one) => [one.name, shown(one.path)])),
  }
}
