import { ipcRenderer } from 'electron'

export const enginePreload = {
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
