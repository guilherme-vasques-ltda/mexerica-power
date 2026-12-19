import { ipcRenderer } from 'electron'

import type { AnyProjectOperation } from '../../src/mexerica/projects/folders-contract'

/** Projects with GitHub repositories (MEP-500), asked of main, which holds the sign-in. */
export const projectsPreloadApi = {
  mexericaProjects: (teamId: string, op: AnyProjectOperation) =>
    ipcRenderer.invoke('mexerica:projects', teamId, op),
}
