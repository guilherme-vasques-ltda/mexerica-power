import { ipcRenderer } from 'electron'

import type { MemoryLimit } from '../../src/mexerica/machine-memory/limit'

/** A machine's RAM limit for new sessions (MEP-997), asked of main, which holds the sign-in. */
export const machineMemoryPreloadApi = {
  mexericaSetMemoryLimit: (deviceId: string, teamId: string, limit: MemoryLimit) =>
    ipcRenderer.invoke('agent:mexericaSetMemoryLimit', deviceId, teamId, limit),
}
