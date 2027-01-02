import { ipcRenderer } from 'electron'

import type { ResponseStyleWindowApi } from '../../shared/mexerica/response-style'

export const responseStylePreloadApi: ResponseStyleWindowApi = {
  mexericaSaveResponseStyle: (teamId, patch) =>
    ipcRenderer.invoke('mexerica:saveResponseStyle', teamId, patch),
}
