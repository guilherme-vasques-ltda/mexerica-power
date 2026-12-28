import { once } from 'node:events'

import { autoUpdater as nativeUpdater } from 'electron'

import { UPDATE_RELAUNCH_ENV } from '../main/instance-lock.ts'
import { markAppQuitting } from '../main/window-session.ts'

import { onDefaultServer } from './default-server.ts'
import { UPDATES_ENABLED } from './release-channel.ts'
import { rememberRestart } from './restart-state.ts'

import type { AppUpdater } from 'electron-updater'

/** Squirrel.Mac takes the download from electron-updater, so it holds it a moment later. */
export function stagedByOs() {
  return process.platform === 'darwin'
    ? once(nativeUpdater, 'update-downloaded')
    : Promise.resolve()
}

const STAGE_MS = 5 * 60_000
let staged: string | null = null

/** The separate channel leaves the download out of Squirrel.Mac until a restart is wanted. Taking it
 * here, before the restart, leaves time to call it off. Squirrel keeps what it took and installs it
 * when the app next quits, and electron-updater never notices a newer download replaced it, so each
 * `proof` is staged once, whoever asked for the restart. */
export async function stageForRestart(proof: string) {
  if (process.platform !== 'darwin' || staged === proof) return
  const done = once(nativeUpdater, 'update-downloaded', { signal: AbortSignal.timeout(STAGE_MS) })

  nativeUpdater.checkForUpdates()
  await done
  staged = proof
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
