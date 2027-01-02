import { ipcRenderer } from 'electron'

/** Synced recent sessions (MEP-886), asked of main, which holds the sign-in. */
export const sessionRecentsPreloadApi = {
  mexericaListSessionRecents: (teamId: string) =>
    ipcRenderer.invoke('agent:mexericaListSessionRecents', teamId),
  mexericaRecordSessionRecent: (teamId: string, sessionId: string, openedAt?: number) =>
    ipcRenderer.invoke('agent:mexericaRecordSessionRecent', teamId, sessionId, openedAt),
  mexericaImportSessionRecents: (
    teamId: string,
    visits: { sessionId: string; openedAt: number }[],
  ) => ipcRenderer.invoke('agent:mexericaImportSessionRecents', teamId, visits),
  mexericaForgetSessionRecents: (teamId: string, sessionIds: string[]) =>
    ipcRenderer.invoke('agent:mexericaForgetSessionRecents', teamId, sessionIds),
}
