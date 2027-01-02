import { ipcRenderer } from 'electron'

import type { GoogleAccessApi } from '../../shared/mexerica/google-access.ts'

const googleAccess: GoogleAccessApi = {
  googleAccessRead: (teamId, connectionId) =>
    ipcRenderer.invoke('agent:googleAccessRead', teamId, connectionId),
  googleAccessDeclare: (teamId, connectionId, declaration) =>
    ipcRenderer.invoke('agent:googleAccessDeclare', teamId, connectionId, declaration),
  googleAccessRevoke: (teamId, connectionId, request) =>
    ipcRenderer.invoke('agent:googleAccessRevoke', teamId, connectionId, request),
}

export const enginePreload = {
  engineEnabled: () => ipcRenderer.invoke('agent:engineEnabled'),
  mexericaAiOffered: () => ipcRenderer.invoke('agent:mexericaAiOffered'),
  mexericaConnectAiProveKey: (baseUrl: string, protocol: string, key: string) =>
    ipcRenderer.invoke('agent:mexericaConnectAiProveKey', baseUrl, protocol, key),
  mexericaConnectAiLinks: () => ipcRenderer.invoke('agent:mexericaConnectAiLinks'),
  mexericaConnectAiLink: (link: unknown) => ipcRenderer.invoke('agent:mexericaConnectAiLink', link),
  mexericaConnectAiUnlink: (instanceId: string) =>
    ipcRenderer.invoke('agent:mexericaConnectAiUnlink', instanceId),
  mexericaModelCheck: (input: unknown) => ipcRenderer.invoke('agent:mexericaModelCheck', input),
  piConnections: () => ipcRenderer.invoke('agent:piConnections'),
  piConnect: (setup: unknown) => ipcRenderer.invoke('agent:piConnect', setup),
  piConnectionRename: (id: string, name: string) =>
    ipcRenderer.invoke('agent:piConnectionRename', id, name),
  piConnectionKey: (id: string, key: string) =>
    ipcRenderer.invoke('agent:piConnectionKey', id, key),
  piConnectionRemove: (id: string) => ipcRenderer.invoke('agent:piConnectionRemove', id),
  engineDefault: (team: string, source: string, model?: string) =>
    ipcRenderer.invoke('agent:engineDefault', team, source, model),
  engineOffer: () => ipcRenderer.invoke('agent:engineOffer'),
  engineConnect: (team: string, setup: unknown) =>
    ipcRenderer.invoke('agent:engineConnect', team, setup),
  engineRemove: (instance: string) => ipcRenderer.invoke('agent:engineRemove', instance),
  engineRename: (instance: string, label: string) =>
    ipcRenderer.invoke('agent:engineRename', instance, label),
  engineAdoptLegacy: (team: string, instance: string) =>
    ipcRenderer.invoke('agent:engineAdoptLegacy', team, instance),
  engineModels: (instance: string, action: unknown) =>
    ipcRenderer.invoke('agent:engineModels', instance, action),
  engineMove: (request: unknown) => ipcRenderer.invoke('agent:engineMove', request),
  engineMoveStart: (request: unknown) => ipcRenderer.invoke('agent:engineMoveStart', request),
  engineChange: (input: unknown) => ipcRenderer.invoke('agent:engineChange', input),
  ...googleAccess,
}
