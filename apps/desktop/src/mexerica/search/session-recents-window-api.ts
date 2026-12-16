export type SessionRecentVisit = { sessionId: string; openedAt: number }

export type SessionRecentsWindowApi = {
  mexericaListSessionRecents(teamId: string): Promise<{ visits: SessionRecentVisit[] }>
  mexericaRecordSessionRecent(
    teamId: string,
    sessionId: string,
    openedAt?: number,
  ): Promise<{ visits: SessionRecentVisit[] }>
  mexericaImportSessionRecents(
    teamId: string,
    visits: SessionRecentVisit[],
  ): Promise<{ visits: SessionRecentVisit[] }>
  mexericaForgetSessionRecents(
    teamId: string,
    sessionIds: string[],
  ): Promise<{ visits: SessionRecentVisit[] }>
}
