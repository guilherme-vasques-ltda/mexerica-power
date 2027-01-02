import { ipcRenderer } from 'electron'

import type { AutoCompactionWindowApi } from '../../shared/mexerica/auto-compaction'

export const autoCompactionPreloadApi: AutoCompactionWindowApi = {
  mexericaReadAutoCompaction: (teamId, model) =>
    ipcRenderer.invoke('mexerica:readAutoCompaction', teamId, model),
  mexericaSaveAutoCompaction: (teamId, patch) =>
    ipcRenderer.invoke('mexerica:saveAutoCompaction', teamId, patch),
  mexericaBackgroundSummary: (target) => ipcRenderer.invoke('mexerica:backgroundSummary', target),
  mexericaSaveBackgroundSummary: (target, limits) =>
    ipcRenderer.invoke('mexerica:saveBackgroundSummary', target, limits),
}
