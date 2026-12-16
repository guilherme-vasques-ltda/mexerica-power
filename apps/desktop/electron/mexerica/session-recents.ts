// Synced recent sessions IPC bridge (MEP-886): talks to /agent/session-recents in main.
import { callJson, teamQuery } from '../agent/http.ts'

export type SessionRecentVisit = { sessionId: string; openedAt: number }
export type SessionRecentsResponse = { visits: SessionRecentVisit[] }

export function listSessionRecents(teamId: string): Promise<SessionRecentsResponse> {
  return callJson<SessionRecentsResponse>('GET', `/agent/session-recents${teamQuery(teamId)}`)
}

export function recordSessionRecent(
  teamId: string,
  sessionId: string,
  openedAt?: number,
): Promise<SessionRecentsResponse> {
  return callJson<SessionRecentsResponse>('POST', '/agent/session-recents', {
    teamId,
    sessionId,
    ...(openedAt !== undefined ? { openedAt } : {}),
  })
}

export function importSessionRecents(
  teamId: string,
  visits: SessionRecentVisit[],
): Promise<SessionRecentsResponse> {
  return callJson<SessionRecentsResponse>('POST', '/agent/session-recents/import', {
    teamId,
    visits,
  })
}

export function forgetSessionRecents(
  teamId: string,
  sessionIds: string[],
): Promise<SessionRecentsResponse> {
  const unique = [...new Set(sessionIds.map((id) => id.trim()).filter(Boolean))]

  if (unique.length === 0) return Promise.resolve({ visits: [] })
  if (unique.length === 1) {
    return callJson<SessionRecentsResponse>(
      'DELETE',
      `/agent/session-recents/${encodeURIComponent(unique[0])}${teamQuery(teamId)}`,
    )
  }
  const params = new URLSearchParams({ teamId })

  for (const id of unique) params.append('sessionId', id)

  return callJson<SessionRecentsResponse>('DELETE', `/agent/session-recents?${String(params)}`)
}

/** Recent-sessions IPC channels, spread into `mexericaAgentChannels` (agent-channels.ts). */
export const sessionRecentsChannels = {
  'agent:mexericaListSessionRecents': (_e: unknown, teamId: string) => listSessionRecents(teamId),
  'agent:mexericaRecordSessionRecent': (
    _e: unknown,
    teamId: string,
    sessionId: string,
    openedAt?: number,
  ) => recordSessionRecent(teamId, sessionId, openedAt),
  'agent:mexericaImportSessionRecents': (
    _e: unknown,
    teamId: string,
    visits: SessionRecentVisit[],
  ) => importSessionRecents(teamId, visits),
  'agent:mexericaForgetSessionRecents': (_e: unknown, teamId: string, sessionIds: string[]) =>
    forgetSessionRecents(teamId, sessionIds),
}
