import { voiceRequest } from './voice-request.ts'

/** Which audio tools: one person's per service, or one Bot's switch. */
export type AudioToolsTarget = { service: string } | { botId: string }

const pathOf = (teamId: string, target: AudioToolsTarget) =>
  `/mexerica-voice/audio-tools/${
    'botId' in target
      ? `bots/${encodeURIComponent(target.botId)}`
      : encodeURIComponent(target.service)
  }?teamId=${encodeURIComponent(teamId)}`

/** Audio tools for Bots (MEP-945): read with no body, saved with one. The app reads the answers. */
export const audioToolsChannels = {
  'mexerica:audioTools': async (
    _e: unknown,
    teamId: string,
    target: AudioToolsTarget,
    body?: unknown,
  ) => voiceRequest(body === undefined ? 'GET' : 'PUT', pathOf(teamId, target), body, 200),
}
