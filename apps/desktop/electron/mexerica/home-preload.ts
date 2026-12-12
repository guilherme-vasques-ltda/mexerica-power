import { ipcRenderer } from 'electron'

import type { HomeOperation } from '../../src/mexerica/home/contract'

/** The apps' home (Sessions on Bots), asked of main, which holds the sign-in. */
export const homePreloadApi = {
  mexericaHome: (teamId: string, op: HomeOperation) =>
    ipcRenderer.invoke('mexerica:home', teamId, op),
}
