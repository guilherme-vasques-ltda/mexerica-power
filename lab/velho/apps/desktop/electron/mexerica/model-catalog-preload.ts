import { ipcRenderer } from 'electron'

export const modelCatalogPreloadApi = {
  mexericaModelCatalog: (teamId: string) => ipcRenderer.invoke('mexerica:modelCatalog', teamId),
}
