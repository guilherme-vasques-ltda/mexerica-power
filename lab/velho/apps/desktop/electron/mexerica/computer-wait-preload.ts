import { ipcRenderer } from 'electron'

/** Held sends for an offline computer (MEP-796), asked of main, which holds the sign-in. */
export const computerWaitPreloadApi = {
  mexericaComputerWaitDraft: (sessionId: string, waitId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:mexericaComputerWaitDraft', sessionId, waitId, teamId),
  mexericaDismissComputerWaitDraft: (sessionId: string, waitId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:mexericaDismissComputerWaitDraft', sessionId, waitId, teamId),
  mexericaPromoteQueuedMessage: (
    sessionId: string,
    messageId: string,
    intentId: string,
    teamId?: string,
    expectedRuntimeId?: string,
  ) =>
    ipcRenderer.invoke(
      'agent:mexericaPromoteQueuedMessage',
      sessionId,
      messageId,
      intentId,
      teamId,
      expectedRuntimeId,
    ),
}
