import { ipcRenderer } from 'electron'

export const enginePreload = {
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
