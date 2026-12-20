import { ipcRenderer } from 'electron'

/** Whether the signed-in server announces the destructive command check (MEP-1411). */
export const approvalDefaultPreloadApi = {
  mexericaCatastropheGuard: () => ipcRenderer.invoke('mexerica:catastropheGuard'),
}
