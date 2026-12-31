import { ipcRenderer } from 'electron'

import type { AgentExchangesWindowApi } from '../../shared/mexerica/agent-exchanges'

export const agentExchangesPreloadApi: AgentExchangesWindowApi = {
  mexericaAgentExchangesAvailable: (teamId) =>
    ipcRenderer.invoke('mexerica:agentExchangesAvailable', teamId),
  mexericaAgentExchange: (teamId, sessionId, peerId) =>
    ipcRenderer.invoke('mexerica:agentExchange', teamId, sessionId, peerId),
}
