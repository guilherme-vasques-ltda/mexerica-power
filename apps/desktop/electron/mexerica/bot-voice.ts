import { voiceRequest } from './voice-request.ts'

const botPath = (teamId: string, botId: string) =>
  `/mexerica-voice/bots/${encodeURIComponent(botId)}?teamId=${encodeURIComponent(teamId)}`

/** Each Bot's voice, on its own path: no other change to the Bot carries it. The app reads the answers. */
export const botVoiceChannels = {
  'mexerica:botVoices': async (_e: unknown, teamId: string, botIds: string[]) =>
    botIds.length
      ? voiceRequest(
          'GET',
          `/mexerica-voice/bots?ids=${botIds.map(encodeURIComponent).join(',')}&teamId=${encodeURIComponent(teamId)}`,
          undefined,
          200,
        )
      : { bots: {} },
  'mexerica:botVoice': async (_e: unknown, teamId: string, botId: string) =>
    voiceRequest('GET', botPath(teamId, botId), undefined, 200),
  'mexerica:saveBotVoice': async (_e: unknown, teamId: string, botId: string, voice: unknown) =>
    voiceRequest('PUT', botPath(teamId, botId), voice, 200),
}
