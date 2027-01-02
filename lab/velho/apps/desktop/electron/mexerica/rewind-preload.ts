import { ipcRenderer } from 'electron'

import type { RewindWindowApi } from '../../shared/mexerica/rewind'

export const rewindPreloadApi: RewindWindowApi = {
  mexericaRewind: (...args) => ipcRenderer.invoke('agent:mexericaRewind', ...args),
  mexericaUndoRewind: (...args) => ipcRenderer.invoke('agent:mexericaUndoRewind', ...args),
}
