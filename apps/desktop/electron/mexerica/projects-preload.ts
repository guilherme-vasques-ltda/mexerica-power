import { ipcRenderer } from 'electron'

import type { AnyProjectOperation } from '../../shared/mexerica/project-folders'

/** Projects with GitHub repositories (MEP-500), asked of main, which holds the sign-in. */
export const projectsPreloadApi = {
  mexericaProjects: (teamId: string, op: AnyProjectOperation) =>
    ipcRenderer.invoke('mexerica:projects', teamId, op),
  mexericaSaveDeliverablesZip: (defaultPath: string, bytes: Uint8Array) =>
    ipcRenderer.invoke('mexerica:saveDeliverablesZip', defaultPath, bytes),
}
