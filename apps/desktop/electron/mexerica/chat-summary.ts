import { AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  ChatSummary,
  ChatSummarySource,
  ChatSummarySources,
} from '../../shared/mexerica/chat-summary.ts'

const PATH = '/mexerica-chat-summary'
/** Longer than the server gives the AI, so its own answer always comes first. */
const ASK_TIMEOUT_MS = 95_000

export async function chatSummaryAvailable(): Promise<boolean> {
  try {
    await callJson('GET', PATH)

    return true
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404) return false
    throw error
  }
}

export const chatSummaryChannels = {
  'mexerica:chatSummaryAvailable': () => chatSummaryAvailable(),
  'mexerica:chatSummary': (_event: unknown, teamId: string, sessionId: string, locale: string) =>
    callJson<ChatSummary>('POST', PATH, { teamId, sessionId, locale }, ASK_TIMEOUT_MS),
  'mexerica:chatSummarySources': (
    _event: unknown,
    teamId: string,
    sessionId: string,
    sources: Pick<ChatSummarySource, 'messageId' | 'revision'>[],
  ) =>
    callJson<ChatSummarySources>('POST', `${PATH}/sources`, { teamId, sessionId, sources }, 12_000),
}
