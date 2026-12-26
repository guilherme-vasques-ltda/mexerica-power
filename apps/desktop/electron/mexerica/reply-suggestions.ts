import { AtlasHttpError, callJson } from '../agent/http.ts'

import type {
  ReplyPreferences,
  ReplySuggestions,
  ReplySwitch,
} from '../../shared/mexerica/reply-suggestions.ts'

const PATH = '/mexerica-reply-suggestions'
/** Longer than the server gives the AI, so its own answer always comes first. */
const ASK_TIMEOUT_MS = 30_000

export async function readReplySwitch(teamId: string): Promise<ReplySwitch | null> {
  try {
    return await callJson<ReplySwitch>('GET', `${PATH}?teamId=${encodeURIComponent(teamId)}`)
  } catch (error) {
    if (error instanceof AtlasHttpError && error.status === 404) return null
    throw error
  }
}

export const replySuggestionChannels = {
  'mexerica:replySwitch': (_event: unknown, teamId: string) => readReplySwitch(teamId),
  'mexerica:setReplySwitch': (_event: unknown, enabled: boolean) =>
    callJson<ReplySwitch>('PUT', PATH, { enabled }, 12_000),
  'mexerica:setReplyPreferences': (
    _event: unknown,
    teamId: string,
    preferences: ReplyPreferences,
  ) => callJson<ReplySwitch>('PUT', PATH, { teamId, preferences }, 12_000),
  'mexerica:replySuggestions': (_event: unknown, channelId: string, messageId: string) =>
    callJson<ReplySuggestions>('POST', PATH, { channelId, messageId }, ASK_TIMEOUT_MS),
}
