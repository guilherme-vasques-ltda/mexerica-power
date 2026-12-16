import { ipcRenderer } from 'electron'

import type { ElicitationDecisionPayload } from '../../src/mexerica/mcp-extras/contract'

export const mcpExtrasPreloadApi = {
  mexericaListMcpElicitations: (sessionId: string, teamId: string) =>
    ipcRenderer.invoke('mexerica:mcpElicitations', sessionId, teamId),
  mexericaRespondMcpElicitation: (
    sessionId: string,
    teamId: string,
    elicitationId: string,
    payload: ElicitationDecisionPayload,
  ) =>
    ipcRenderer.invoke('mexerica:respondMcpElicitation', sessionId, teamId, elicitationId, payload),
  mexericaOpenElicitationUrl: (url: string) =>
    ipcRenderer.invoke('mexerica:openElicitationUrl', url),
  mexericaListMcpPrompts: (sessionId: string, teamId: string) =>
    ipcRenderer.invoke('mexerica:mcpPrompts', sessionId, teamId),
  mexericaGetMcpPrompt: (
    sessionId: string,
    teamId: string,
    serverId: string,
    promptName: string,
    args: Record<string, string>,
  ) => ipcRenderer.invoke('mexerica:getMcpPrompt', sessionId, teamId, serverId, promptName, args),
}
