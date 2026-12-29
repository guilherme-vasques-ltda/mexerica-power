import { AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  ChatSummary,
  ChatSummarySource,
  ChatSummarySources,
} from '../../shared/mexerica/chat-summary.ts'

import type { WorkImagePage } from '../../shared/mexerica/work-images.ts'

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
  'mexerica:workImages': async (
    _event: unknown,
    teamId: string,
    sessionId: string,
    before?: string,
  ) => {
    const params = new URLSearchParams({ teamId })

    if (before) params.set('before', before)
    try {
      return await callJson<WorkImagePage>(
        'GET',
        `/agent/conversations/${encodeURIComponent(sessionId)}/work-images?${params.toString()}`,
      )
    } catch (error) {
      if (error instanceof AtlasHttpError && error.status === 404) return null
      throw error
    }
  },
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
