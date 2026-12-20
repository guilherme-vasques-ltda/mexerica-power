// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

export const windowCaptureApi = {
  windowCaptureGetState: () => ipcRenderer.invoke('window-capture:getState'),
  windowCaptureSetEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('window-capture:setEnabled', enabled),
  windowCaptureStart: () => ipcRenderer.invoke('window-capture:start'),
  windowCaptureList: () => ipcRenderer.invoke('window-capture:list'),
  windowCaptureCapture: (id: string) => ipcRenderer.invoke('window-capture:capture', id),
  windowCaptureRequestPermission: () => ipcRenderer.invoke('window-capture:requestPermission'),
  onWindowCaptureOpenPicker: (listener: () => void): (() => void) => {
    const handler = () => listener()

    ipcRenderer.on('window-capture:open-picker', handler)

    return () => ipcRenderer.removeListener('window-capture:open-picker', handler)
  },
  onWindowCaptureResult: (
    listener: (payload: {
      ok: boolean
      bytes?: Uint8Array
      text?: string
      count?: number
      reason?: string
    }) => void,
  ): (() => void) => {
    const handler = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload)

    ipcRenderer.on('window-capture:result', handler)

    return () => ipcRenderer.removeListener('window-capture:result', handler)
  },
}
