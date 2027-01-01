// The copies kept for each round (MEP-1305), wired to the app: its data folder, the signed-in
// account, the server's announcement and the worker the build puts next to the main bundle.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { app, shell } from 'electron'

import { TURN_UNDO_ENABLED, serverKeepsTurnKeys } from '../../../shared/mexerica/turn-undo.ts'
import { callJson } from '../../agent/http.ts'
import { authSession } from '../../auth-session.ts'
import { taskActivity } from '../../main/local-runtime/sleep-prevention-electron.ts'
import { isPickedFolders, PROJECT_FOLDERS_FILE } from '../project-folders-core.ts'

import { ownerOf } from './account.ts'
import { CheckpointPool } from './pool.ts'
import { registerHistory } from './history-channel.ts'
import { checkpointService } from './service.ts'

const userData = app.getPath('userData')
let announced: { epoch: number; on: boolean } | undefined

/** Asked once per account: the server says it stores each round's key on its reply (`turnUndo: 2`). */
function serverAnnounces() {
  const ctx = authSession.context()

  if (announced?.epoch === ctx.epoch) return announced.on
  announced = { epoch: ctx.epoch, on: false }
  if (!TURN_UNDO_ENABLED || !ctx.token) return false
  const epoch = ctx.epoch

  void callJson<{ turnUndo?: unknown }>('GET', '/agent/bots/capabilities', undefined, 5000)
    .then((features) => {
      if (announced?.epoch === epoch) announced.on = serverKeepsTurnKeys(features?.turnUndo)
    })
    .catch(() => {})

  return false
}

async function picked(owner: string) {
  try {
    const data: unknown = JSON.parse(
      await readFile(path.join(userData, PROJECT_FOLDERS_FILE), 'utf8'),
    )

    return isPickedFolders(data) ? data.folders.filter((item) => item.owner === owner) : []
  } catch {
    return []
  }
}

const here = path.dirname(fileURLToPath(import.meta.url))
/** Kept out of the archive (`asarUnpack`): a worker cannot start from inside it. */
const workerFile = path
  .join(here, 'checkpoints-worker.cjs')
  .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)

export const turnCheckpoints = checkpointService({
  userData,
  downloads: app.getPath('downloads'),
  session: authSession,
  enabled: () => TURN_UNDO_ENABLED && serverAnnounces(),
  pool: new CheckpointPool(pathToFileURL(workerFile)),
  picked,
  excludeFromBackup: (dir) =>
    process.platform === 'darwin'
      ? new Promise((resolve) =>
          execFile('/usr/bin/tmutil', ['addexclusion', dir], () => resolve(undefined)),
        )
      : Promise.resolve(),
  trash: (file) => shell.trashItem(file),
  tasksBusy: () => taskActivity.refresh(),
})

if (TURN_UNDO_ENABLED) {
  turnCheckpoints.start()
  registerHistory(turnCheckpoints.remote)
}

/** A conversation folder this app sends with a turn (`agent/chat.ts`). */
export function rememberConversationFolder(folder: string | undefined) {
  if (ownerOf(authSession.context())) void turnCheckpoints.remember(folder)
}
