import { once } from 'node:events'

import { autoUpdater as nativeUpdater } from 'electron'

import { UPDATE_RELAUNCH_ENV } from '../main/instance-lock.ts'
import { markAppQuitting } from '../main/window-session.ts'

import { onDefaultServer } from './default-server.ts'
import { desktopUpdates } from './desktop-update-channel.ts'
import { UPDATES_ENABLED } from './release-channel.ts'
import { rememberRestart } from './restart-state.ts'

import type { AppUpdater } from 'electron-updater'

/** Squirrel.Mac takes the download from electron-updater, so it holds it a moment later. */
export function stagedByOs() {
  return process.platform === 'darwin'
    ? once(nativeUpdater, 'update-downloaded')
    : Promise.resolve()
}

/** On the separate channel macOS stages the update only after the restart is asked for, which
 * leaves a wait nothing can call off; on the legacy one it is staged before it is offered. */
export function canRestartInBackground(separateChannel: boolean) {
  if (process.platform === 'darwin') return !separateChannel

  return process.platform === 'win32' || Boolean(process.env.APPIMAGE)
}

export const autoRestartSupported = () =>
  UPDATES_ENABLED && onDefaultServer() && canRestartInBackground(Boolean(desktopUpdates.recovery))

export function restartIntoUpdate(updater: AppUpdater, version: string, background: boolean) {
  if (!rememberRestart(version, background) && background) return false
  markAppQuitting()
  process.env[UPDATE_RELAUNCH_ENV] = '1'
  if (background) updater.quitAndInstall(true, true)
  else updater.quitAndInstall()

  return true
}
