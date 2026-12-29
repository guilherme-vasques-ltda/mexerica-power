import { once } from 'node:events'

import { autoUpdater as nativeUpdater } from 'electron'

import { UPDATE_RELAUNCH_ENV } from '../main/instance-lock.ts'
import { markAppQuitting } from '../main/window-session.ts'

import { onDefaultServer } from './default-server.ts'
import { UPDATES_ENABLED } from './release-channel.ts'
import { rememberRestart } from './restart-state.ts'
import { noteStaged, stagedProof } from './withdrawn-update.ts'

import type { AppUpdater } from 'electron-updater'

/** Squirrel.Mac takes the download from electron-updater, so it holds it a moment later. */
export function stagedByOs() {
  return process.platform === 'darwin'
    ? once(nativeUpdater, 'update-downloaded')
    : Promise.resolve()
}

const STAGE_MS = 5 * 60_000
let handing: Promise<void> | null = null

/** Outlives the wait below: Squirrel cannot be stopped, so what it takes late is noted too. */
function handToSquirrel(version: string, proof: string) {
  const done = once(nativeUpdater, 'update-downloaded')
    .then(() => noteStaged({ version, proof }))
    .finally(() => {
      handing = null
    })

  nativeUpdater.checkForUpdates()

  return done
}

/** The separate channel leaves the download out of Squirrel.Mac until a restart is wanted. Taking it
 * here, before the restart, leaves time to call it off. Squirrel keeps what it took and installs it
 * when the app next quits, and electron-updater never notices a newer download replaced it, so each
 * `proof` is staged once, whoever asked for the restart, and after any still being taken. */
export async function stageForRestart(version: string, proof: string) {
  if (process.platform !== 'darwin' || stagedProof() === proof) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Squirrel.Mac took too long')), STAGE_MS)
  })

  try {
    while (stagedProof() !== proof) {
      handing ??= handToSquirrel(version, proof)
      await Promise.race([handing, late])
    }
  } finally {
    clearTimeout(timer)
  }
}

/** A newer download takes the place of one already staged, so quitting installs the newer one.
 * `live` asks the policy again: the download may have taken long. */
export async function replaceStaged(
  version: string,
  proof: string | null,
  live: () => Promise<{ proof: string | null }>,
) {
  if (!proof || !(stagedProof() || handing)) return
  if ((await live()).proof !== proof) throw new Error('The update changed while it downloaded')
  await stageForRestart(version, proof)
}

/** A Linux package asks for a password, so only the AppImage can restart unattended there. */
export const canRestartInBackground = () =>
  process.platform !== 'linux' || Boolean(process.env.APPIMAGE)

export const autoRestartSupported = () =>
  UPDATES_ENABLED && onDefaultServer() && canRestartInBackground()

export function restartIntoUpdate(updater: AppUpdater, version: string, background: boolean) {
  if (!rememberRestart(version, background) && background) return false
  markAppQuitting()
  process.env[UPDATE_RELAUNCH_ENV] = '1'
  if (background) updater.quitAndInstall(true, true)
  else updater.quitAndInstall()

  return true
}
