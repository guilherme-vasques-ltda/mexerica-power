// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { WindowMobileSimulatorApi } from '../../src/mexerica/mobile-simulator/contract.ts'

export const mobileSimulatorApi: WindowMobileSimulatorApi = {
  mobileSimulator: (channel, teamId, input) => {
    if (!channel.startsWith('mobile-simulator:'))
      return Promise.reject(new Error('Invalid mobile simulator channel'))

    return ipcRenderer.invoke(channel, teamId, input)
  },
}
