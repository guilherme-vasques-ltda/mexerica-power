import { ipcRenderer } from 'electron'

import type {
  ComputerUseState,
  ComputerUseWindowApi,
} from '../../src/mexerica/computer-use/contract'

/** Stop and Resume for the bots on this computer (MEP-1077); the state is pushed on every change. */
export const computerUsePreloadApi: ComputerUseWindowApi = {
  mexericaComputerUse: () => ipcRenderer.invoke('mexerica:computerUse'),
  mexericaPauseComputerUse: () => ipcRenderer.invoke('mexerica:pauseComputerUse'),
  mexericaResumeComputerUse: () => ipcRenderer.invoke('mexerica:resumeComputerUse'),
  onMexericaComputerUse: (cb) => {
    const handler = (_e: unknown, state: ComputerUseState) => cb(state)

    ipcRenderer.on('mexerica:computerUse:state', handler)

    return () => ipcRenderer.off('mexerica:computerUse:state', handler)
  },
}
