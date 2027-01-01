import { ipcRenderer } from 'electron'

export const planFirstPreloadApi = {
  mexericaPlanFirst: (sessionId: string, teamId?: string) =>
    ipcRenderer.invoke('agent:mexericaPlanFirst', sessionId, teamId),
  mexericaDecidePlanFirst: (
    sessionId: string,
    decision: string,
    version: number,
    teamId?: string,
  ) => ipcRenderer.invoke('agent:mexericaDecidePlanFirst', sessionId, decision, version, teamId),
}
