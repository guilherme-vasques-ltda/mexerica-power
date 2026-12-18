import { ipcRenderer } from 'electron'

import type { CatalogPageQuery, ConnectorProbe } from '../../src/mexerica/composio/window-bridge'

export const catalogPreloadApi = {
  mexericaProbeConnector: (args: ConnectorProbe) =>
    ipcRenderer.invoke('mexerica:probeConnector', args),
  atlasCatalogCapabilities: () => ipcRenderer.invoke('atlas:catalogCapabilities'),
  atlasCatalogServices: (query: { q?: string; cursor?: string; team?: string; all?: true }) =>
    ipcRenderer.invoke('atlas:catalogServices', query),
  atlasCatalogPage: (query: CatalogPageQuery) => ipcRenderer.invoke('atlas:catalogPage', query),
  atlasCatalogCounts: (query: CatalogPageQuery) => ipcRenderer.invoke('atlas:catalogCounts', query),
  atlasCatalogConnections: (teamId: string) =>
    ipcRenderer.invoke('atlas:catalogConnections', teamId),
  atlasStartCatalogConnection: (teamId: string, toolkit: string, again?: string) =>
    ipcRenderer.invoke('atlas:startCatalogConnection', teamId, toolkit, again),
  atlasConnectCatalogInWindow: (
    teamId: string,
    toolkit: string,
    reconnect?: string,
    space?: 'team',
  ) => ipcRenderer.invoke('atlas:connectCatalogInWindow', teamId, toolkit, reconnect, space),
  atlasStartCatalogKeyConnection: (teamId: string, toolkit: string, again?: string) =>
    ipcRenderer.invoke('atlas:startCatalogKeyConnection', teamId, toolkit, again),
  atlasRequestCatalogSetup: (teamId: string, toolkit: string) =>
    ipcRenderer.invoke('atlas:requestCatalogSetup', teamId, toolkit),
  mexericaOfficialMcpList: (teamId: string) =>
    ipcRenderer.invoke('mexerica:officialMcpList', teamId),
  mexericaStartOfficialMcp: (teamId: string, provider: string, acceptBroad?: boolean) =>
    ipcRenderer.invoke('mexerica:officialMcpStart', teamId, provider, acceptBroad),
  mexericaDisconnectOfficialMcp: (teamId: string, provider: string) =>
    ipcRenderer.invoke('mexerica:officialMcpDisconnect', teamId, provider),
}
