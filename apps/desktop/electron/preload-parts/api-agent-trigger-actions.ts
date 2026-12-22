import { ipcRenderer } from 'electron'

import type { CreateAgentTriggerInput } from '../../src/api/agent-trigger-types'

/** Creating an automation in the calendar (MEP-1784) and running one now (MEP-1780). */
export const agentTriggerActionsApi = {
  agentCreateTrigger: (input: CreateAgentTriggerInput, teamId: string) =>
    ipcRenderer.invoke('agent:createTrigger', input, teamId),
  agentRunTrigger: (triggerId: string, requestId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:runTrigger', triggerId, requestId, teamId),
}
