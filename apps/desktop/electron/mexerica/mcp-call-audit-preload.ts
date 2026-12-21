import { ipcRenderer } from 'electron'

import type { McpCallAuditWindowApi } from '../../shared/mexerica/mcp-call-audit'

export const mcpCallAuditPreloadApi: McpCallAuditWindowApi = {
  mexericaMcpCalls: (teamId, params) => ipcRenderer.invoke('mexerica:mcpCalls', teamId, params),
  mexericaMcpCallsSummary: (teamId, since) =>
    ipcRenderer.invoke('mexerica:mcpCallsSummary', teamId, since),
}
