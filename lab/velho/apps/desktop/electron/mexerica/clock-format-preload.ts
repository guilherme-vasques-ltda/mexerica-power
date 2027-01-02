import { ipcRenderer } from 'electron'

import type { ClockFormat, ClockWindowApi } from '../../shared/mexerica/clock-format.ts'

export const clockPreloadApi: ClockWindowApi = {
  get: () => ipcRenderer.invoke('mexerica:clock:get'),
  set: (format) => ipcRenderer.invoke('mexerica:clock:set', format),
  subscribe: (listener) => {
    const receive = (_event: unknown, format: ClockFormat) => listener(format)

    ipcRenderer.on('mexerica:clock:changed', receive)

    return () => ipcRenderer.off('mexerica:clock:changed', receive)
  },
}
