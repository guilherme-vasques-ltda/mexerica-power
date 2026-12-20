// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type {
  MobileSimulatorChannel,
  WindowMobileSimulatorApi,
} from '../../shared/mexerica/mobile-simulator.ts'

export const mobileSimulatorChannels: readonly MobileSimulatorChannel[] = [
  'mobile-simulator:diagnose',
  'mobile-simulator:list',
  'mobile-simulator:boot',
  'mobile-simulator:shutdown',
  'mobile-simulator:screenshot',
  'mobile-simulator:appearance',
  'mobile-simulator:input',
  'mobile-simulator:open-simulator',
  'mobile-simulator:release',
]

export const mobileSimulatorApi: WindowMobileSimulatorApi = {
  mobileSimulator: (channel, teamId, input) => {
    if (!(mobileSimulatorChannels as readonly string[]).includes(channel))
      return Promise.reject(new Error('Invalid mobile simulator channel'))

    return ipcRenderer.invoke(channel, teamId, input)
  },
}
