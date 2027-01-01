import { ipcRenderer } from 'electron'

import type { UsageDataWindowApi } from '../../shared/mexerica/usage-data'

export const usageDataApi: UsageDataWindowApi = {
  usageDataState: () => ipcRenderer.invoke('usage-data:state'),
  usageDataSet: (send) => ipcRenderer.invoke('usage-data:set', send),
  usageDataAsk: () => ipcRenderer.invoke('usage-data:ask'),
  usageDataCapture: (name, props) => {
    ipcRenderer.invoke('usage-data:capture', name, props).catch(() => {})
  },
}
