import { ipcRenderer } from 'electron'

import type { createAgentTrigger } from '../agent/triggers'

/** Creating an automation in the calendar (MEP-1784) and running one now (MEP-1780). */
export const agentTriggerActionsApi = {
  agentCreateTrigger: (input: Parameters<typeof createAgentTrigger>[0], teamId: string) =>
    ipcRenderer.invoke('agent:createTrigger', input, teamId),
  agentRunTrigger: (triggerId: string, requestId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:runTrigger', triggerId, requestId, teamId),
}
