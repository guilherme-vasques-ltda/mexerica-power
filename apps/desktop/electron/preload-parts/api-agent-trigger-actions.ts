import { ipcRenderer } from 'electron'

import type { chooseRoutineAgenda, createAgentTrigger, readRoutineAgenda } from '../agent/triggers'

/** Creating an automation in the calendar (MEP-1784) running one now (MEP-1780) and its items (MEP-1783). */
export const agentTriggerActionsApi = {
  readRoutineAgenda: (...args: Parameters<typeof readRoutineAgenda>) =>
    ipcRenderer.invoke('agent:readRoutineAgenda', ...args),
  chooseRoutineAgenda: (...args: Parameters<typeof chooseRoutineAgenda>) =>
    ipcRenderer.invoke('agent:chooseRoutineAgenda', ...args),
  agentCreateTrigger: (input: Parameters<typeof createAgentTrigger>[0], teamId: string) =>
    ipcRenderer.invoke('agent:createTrigger', input, teamId),
  agentRunTrigger: (triggerId: string, requestId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:runTrigger', triggerId, requestId, teamId),
  agentTriggerItems: (triggerId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:triggerItems', triggerId, teamId),
  agentTriggerQuote: (triggerId: string, itemId: string, versionId: string, teamId: string) =>
    ipcRenderer.invoke('agent:triggerQuote', triggerId, itemId, versionId, teamId),
  agentTriggerItemAgain: (triggerId: string, itemId: string, again: boolean, teamId?: string) =>
    ipcRenderer.invoke('agent:triggerItemAgain', triggerId, itemId, again, teamId),
}
