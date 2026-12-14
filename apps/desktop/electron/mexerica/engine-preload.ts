import { ipcRenderer } from 'electron'

export const enginePreload = {
  consultations: (scope: unknown) => ipcRenderer.invoke('agent:consultations', scope),
  consultation: (scope: unknown, change: unknown) =>
    ipcRenderer.invoke('agent:consultation', scope, change),
  onEngineHistoryChanged: (refresh: () => void) => {
    const listener = () => refresh()

    ipcRenderer.on('agent:engineHistoryChanged', listener)

    return () => {
      ipcRenderer.removeListener('agent:engineHistoryChanged', listener)
    }
  },
  engineHistory: (team: string, chat: string) =>
    ipcRenderer.invoke('agent:engineHistory', team, chat),
  engineStop: (team: string, chat: string, id: string) =>
    ipcRenderer.invoke('agent:engineStop', team, chat, id),
  engineEnabled: () => ipcRenderer.invoke('agent:engineEnabled'),
  mexericaAiOffered: () => ipcRenderer.invoke('agent:mexericaAiOffered'),
  mexericaConnectAiProveKey: (baseUrl: string, protocol: string, key: string) =>
    ipcRenderer.invoke('agent:mexericaConnectAiProveKey', baseUrl, protocol, key),
  engineWorkspace: (input: unknown) => ipcRenderer.invoke('agent:engineWorkspace', input),
  mexericaConnectAiLinks: () => ipcRenderer.invoke('agent:mexericaConnectAiLinks'),
  mexericaConnectAiLink: (link: unknown) => ipcRenderer.invoke('agent:mexericaConnectAiLink', link),
  mexericaConnectAiUnlink: (instanceId: string) =>
    ipcRenderer.invoke('agent:mexericaConnectAiUnlink', instanceId),
  mexericaModelCheck: (input: unknown) => ipcRenderer.invoke('agent:mexericaModelCheck', input),
  engineDefault: (team: string, source: string, model?: string) =>
    ipcRenderer.invoke('agent:engineDefault', team, source, model),
  engineOffer: () => ipcRenderer.invoke('agent:engineOffer'),
  engineConnect: (team: string, setup: unknown) =>
    ipcRenderer.invoke('agent:engineConnect', team, setup),
  engineRemove: (instance: string) => ipcRenderer.invoke('agent:engineRemove', instance),
  engineChange: (input: unknown) => ipcRenderer.invoke('agent:engineChange', input),
}
