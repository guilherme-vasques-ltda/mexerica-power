import { ipcRenderer } from 'electron'

import type { AutoCompactionWindowApi } from '../../shared/mexerica/auto-compaction'

export const autoCompactionPreloadApi: AutoCompactionWindowApi = {
  mexericaReadAutoCompaction: (teamId) => ipcRenderer.invoke('mexerica:readAutoCompaction', teamId),
  mexericaSaveAutoCompaction: (teamId, patch) =>
    ipcRenderer.invoke('mexerica:saveAutoCompaction', teamId, patch),
}
