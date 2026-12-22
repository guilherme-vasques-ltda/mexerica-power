import { ipcRenderer } from 'electron'

import type { UsageSpikeWindowApi } from '../../shared/mexerica/usage-spike'

export const usageSpikePreloadApi: UsageSpikeWindowApi = {
  mexericaReadUsageSpike: (teamId, timeZone) =>
    ipcRenderer.invoke('mexerica:readUsageSpike', teamId, timeZone),
  mexericaSaveUsageSpike: (teamId, enabled) =>
    ipcRenderer.invoke('mexerica:saveUsageSpike', teamId, enabled),
  mexericaClaimUsageSpike: (teamId, day) =>
    ipcRenderer.invoke('mexerica:claimUsageSpike', teamId, day),
}
