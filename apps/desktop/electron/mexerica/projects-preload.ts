import { ipcRenderer } from 'electron'

import type { ProjectOperation } from '../../src/mexerica/projects/contract'

/** Projects with GitHub repositories (MEP-500), asked of main, which holds the sign-in. */
export const projectsPreloadApi = {
  mexericaProjects: (teamId: string, op: ProjectOperation) =>
    ipcRenderer.invoke('mexerica:projects', teamId, op),
}
