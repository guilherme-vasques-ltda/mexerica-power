import { ipcRenderer } from 'electron'

import type { ResourceMonitorApi } from '../../shared/mexerica/resource-monitor'

export const resourceMonitorApi: ResourceMonitorApi = {
  resourceMonitorAvailable: () => ipcRenderer.invoke('resource-monitor:available'),
  resourceMonitorList: (team) => ipcRenderer.invoke('resource-monitor:list', team),
  resourceMonitorAct: (team, action, ids) =>
    ipcRenderer.invoke('resource-monitor:act', team, action, ids),
}
