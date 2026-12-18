import { parseBotVoiceView, parseBotVoiceViews } from '../../src/mexerica/voice/bot-voice.ts'

import { voiceRequest } from './voice-request.ts'

import type { BotVoice } from '../../src/mexerica/voice/bot-voice.ts'

const botPath = (teamId: string, botId: string) =>
  `/mexerica-voice/bots/${encodeURIComponent(botId)}?teamId=${encodeURIComponent(teamId)}`

/** Each Bot's voice, on its own path: no other change to the Bot carries it. */
export const botVoiceChannels = {
  'mexerica:botVoices': async (_e: unknown, teamId: string, botIds: string[]) =>
    botIds.length
      ? parseBotVoiceViews(
          await voiceRequest(
            'GET',
            `/mexerica-voice/bots?ids=${botIds.map(encodeURIComponent).join(',')}&teamId=${encodeURIComponent(teamId)}`,
            undefined,
            200,
          ),
        )
      : {},
  'mexerica:botVoice': async (_e: unknown, teamId: string, botId: string) =>
    parseBotVoiceView(await voiceRequest('GET', botPath(teamId, botId), undefined, 200)),
  'mexerica:saveBotVoice': async (_e: unknown, teamId: string, botId: string, voice: BotVoice) =>
    parseBotVoiceView(await voiceRequest('PUT', botPath(teamId, botId), voice, 200)),
}
