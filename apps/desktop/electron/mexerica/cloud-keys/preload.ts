import { ipcRenderer } from 'electron'

import type { CloudKeysAsk } from '../../../shared/mexerica/cloud-keys.ts'

export const cloudKeysPreloadApi = {
  cloudKeysGive: (teamId: string, ask: CloudKeysAsk, byItself: boolean) =>
    ipcRenderer.invoke('cloudKeys:give', teamId, ask, byItself),
  cloudKeysAuto: (projectId: string) => ipcRenderer.invoke('cloudKeys:auto', projectId),
  cloudKeysSetAuto: (projectId: string, names: string[] | null) =>
    ipcRenderer.invoke('cloudKeys:setAuto', projectId, names),
}
