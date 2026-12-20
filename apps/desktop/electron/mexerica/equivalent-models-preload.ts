import { ipcRenderer } from 'electron'

import type { EquivalentModelsPatch } from '../../shared/mexerica/equivalent-models'

export const equivalentModelPreloadApi = {
  mexericaReadEquivalentModels: (teamId: string) =>
    ipcRenderer.invoke('mexerica:readEquivalentModels', teamId),
  mexericaSaveEquivalentModels: (teamId: string, patch: EquivalentModelsPatch) =>
    ipcRenderer.invoke('mexerica:saveEquivalentModels', teamId, patch),
}
