import { ipcRenderer } from 'electron'

import type { CompactWindowApi } from '../../shared/mexerica/compact'

export const compactPreloadApi: CompactWindowApi = {
  mexericaCompact: (...args) => ipcRenderer.invoke('agent:mexericaCompact', ...args),
}
