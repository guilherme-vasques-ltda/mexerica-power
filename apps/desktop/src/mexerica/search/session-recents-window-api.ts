export type SessionRecentVisit = { sessionId: string; openedAt: number }
export type SessionRecentsResponse = { visits: SessionRecentVisit[]; revision?: number }

export type SessionRecentsWindowApi = {
  mexericaListSessionRecents(teamId: string): Promise<SessionRecentsResponse>
  mexericaRecordSessionRecent(
    teamId: string,
    sessionId: string,
    openedAt?: number,
  ): Promise<SessionRecentsResponse>
  mexericaImportSessionRecents(
    teamId: string,
    visits: SessionRecentVisit[],
  ): Promise<SessionRecentsResponse>
  mexericaForgetSessionRecents(
    teamId: string,
    sessionIds: string[],
  ): Promise<SessionRecentsResponse>
}
