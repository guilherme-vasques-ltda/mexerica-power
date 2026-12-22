import { ipcRenderer } from 'electron'

/** A paused turn (MEP-1574): its capability, its state and the three answers, asked of main. */
export const turnPausePreloadApi = {
  mexericaTurnPauseCapabilities: () => ipcRenderer.invoke('agent:mexericaTurnPauseCapabilities'),
  mexericaTurnPause: (sessionId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:mexericaTurnPause', sessionId, teamId),
  mexericaChatTurnPauses: (chatId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:mexericaChatTurnPauses', chatId, teamId),
  mexericaAnswerTurnPause: (
    sessionId: string,
    pauseId: string,
    action: string,
    teamId?: string,
    targetSessionId?: string,
  ) =>
    ipcRenderer.invoke(
      'agent:mexericaAnswerTurnPause',
      sessionId,
      pauseId,
      action,
      teamId,
      targetSessionId,
    ),
}
