// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Stop and Resume for the bots on this computer (MEP-1077). Only the app's own window reaches
// these channels. A phone pauses through the computer-access request, and resumes there only
// for the owner with "resume from the phone" on (MEP-1241).
import path from 'node:path'

import { app, BrowserWindow } from 'electron'

import { owner } from '../main/local-ipc-owner.ts'
import {
  computerUsePaused,
  onComputerAccessRevoked,
  pauseComputerUse,
  readComputerPreferences,
  resumeComputerUse,
  writeComputerPreferences,
} from '../main/local-runtime/computer-access.ts'

import {
  computerUseActive,
  computerUseChanged,
  onComputerUseChange,
} from './computer-use-activity.ts'

import type { ComputerUseState } from '../../shared/mexerica/computer-use.ts'
import type { IpcMainInvokeEvent } from 'electron'

const dataDir = () => path.join(app.getPath('userData'), 'local-runtime')
const state = (): ComputerUseState => ({
  paused: computerUsePaused(dataDir()),
  active: computerUseActive(),
})

let watching = false

function broadcast(): void {
  const current = state()

  for (const window of BrowserWindow.getAllWindows())
    if (!window.isDestroyed()) window.webContents.send('mexerica:computerUse:state', current)
}

/** Watches once: a bot's call, a pause from here or a phone, and a resume. */
function watch(): void {
  if (watching) return
  watching = true
  onComputerUseChange(broadcast)
  onComputerAccessRevoked(dataDir(), () => setImmediate(broadcast))
}

export const computerUseChannels = {
  'mexerica:computerUse': (event: IpcMainInvokeEvent) => {
    owner(event)
    watch()

    return state()
  },
  'mexerica:pauseComputerUse': (event: IpcMainInvokeEvent) => {
    owner(event)
    watch()
    pauseComputerUse(dataDir())
    computerUseChanged()

    return state()
  },
  'mexerica:resumeComputerUse': (event: IpcMainInvokeEvent) => {
    owner(event)
    watch()
    resumeComputerUse(dataDir())
    computerUseChanged()

    return state()
  },
  // Mexerica (MEP-1241): how free the Bots are changes only from this computer's own window.
  'mexerica:computerPreferences': (event: IpcMainInvokeEvent) => {
    owner(event)

    return readComputerPreferences(dataDir())
  },
  'mexerica:setComputerPreferences': (event: IpcMainInvokeEvent, next: unknown) => {
    owner(event)

    return writeComputerPreferences(dataDir(), next)
  },
}
