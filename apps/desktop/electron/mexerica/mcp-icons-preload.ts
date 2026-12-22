import { ipcRenderer } from 'electron'

/** The icons of custom MCP connections, asked of main, which holds the sign-in. */
export const mcpIconsPreloadApi = {
  mexericaMcpIcons: (teamId: string) => ipcRenderer.invoke('mexerica:mcpIcons', teamId),
  mexericaSaveMcpIcon: (teamId: string, serverId: string, image: string | null) =>
    ipcRenderer.invoke('mexerica:saveMcpIcon', teamId, serverId, image),
  mexericaFetchIconLink: (url: string) => ipcRenderer.invoke('mexerica:fetchIconLink', url),
  mexericaMcpSiteIcon: (address: string) => ipcRenderer.invoke('mexerica:mcpSiteIcon', address),
}
