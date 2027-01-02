import { ipcRenderer } from 'electron'

import type { OutsideCheckOp } from './outside-check.ts'

/** The check of outside text (MEP-1744), asked of main, which holds the sign-in. */
export const outsideCheckPreloadApi = {
  mexericaOutsideCheck: (op: OutsideCheckOp) => ipcRenderer.invoke('mexerica:outsideCheck', op),
}
