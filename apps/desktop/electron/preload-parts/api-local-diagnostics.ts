import { ipcRenderer } from 'electron'

import type {
  LocalDiagnosticsEvent,
  LocalProcessActionRequest,
} from '../../shared/types/local-diagnostics-types'

const listeners = new Set<(event: LocalDiagnosticsEvent) => void>()
const dispatch = (_event: unknown, payload: LocalDiagnosticsEvent) => {
  for (const callback of listeners) callback(payload)
}

export const localDiagnosticsApi = {
  localDiagnosticsGetState: () => ipcRenderer.invoke('local-diagnostics:get-state'),
  localDiagnosticsListPorts: (fresh?: boolean) =>
    ipcRenderer.invoke('local-diagnostics:list-ports', fresh),
  localDiagnosticsAction: (request: LocalProcessActionRequest) =>
    ipcRenderer.invoke('local-diagnostics:action', request),
  onLocalDiagnosticsEvent: (callback: (event: LocalDiagnosticsEvent) => void) => {
    const listener = (event: LocalDiagnosticsEvent) => callback(event)

    listeners.add(listener)
    if (listeners.size === 1) {
      ipcRenderer.on('local-diagnostics:event', dispatch)
      void ipcRenderer.invoke('local-diagnostics:subscribe').catch(() => {})
    }

    return () => {
      if (!listeners.delete(listener) || listeners.size) return
      ipcRenderer.off('local-diagnostics:event', dispatch)
      void ipcRenderer.invoke('local-diagnostics:unsubscribe').catch(() => {})
    }
  },
}
