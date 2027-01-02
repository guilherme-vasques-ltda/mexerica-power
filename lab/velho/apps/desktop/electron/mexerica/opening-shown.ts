import { ipcMain } from 'electron'

import { OPENING_SHOWN } from '../../shared/mexerica/opening.ts'

const LONGEST_WAIT_MS = 6_000

/**
 * Waits for the opening to be on screen: starting this computer's agents costs the same processor
 * the window opens with. Nobody signed in, or a slow list, waits only so long.
 */
export function openingShown(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      ipcMain.off(OPENING_SHOWN, done)
      resolve()
    }
    const timer = setTimeout(done, LONGEST_WAIT_MS)

    ipcMain.on(OPENING_SHOWN, done)
  })
}
