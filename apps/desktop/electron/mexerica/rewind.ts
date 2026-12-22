import { callJson } from '../agent/http.ts'

const post = (sessionId: string, path: string, body: object) =>
  callJson('POST', `/agent/conversations/${encodeURIComponent(sessionId)}/${path}`, body, 30_000)

export const rewindChannels = {
  'agent:mexericaRewind': (_e: unknown, sessionId: string, messageId: string, teamId: string) =>
    post(sessionId, 'rewind', { messageId, teamId }),
  'agent:mexericaUndoRewind': (_e: unknown, sessionId: string, rewindId: string, teamId: string) =>
    post(sessionId, 'rewind/undo', { rewindId, teamId }),
}
