import {
  areaBatchBody,
  areaChangeBody,
  reserveAreaVersion,
} from '../../shared/mexerica/voice/bot-area-wire.ts'
import { areaText, BOT_VOICE_AREAS } from '../../shared/mexerica/voice/bot-voice-areas.ts'
import { buildAtlasError } from '../atlas/error.ts'

import { voiceRequest } from './voice-request.ts'

const teamQuery = (teamId: string) => `teamId=${encodeURIComponent(teamId)}`
const invalid = () => buildAtlasError('Could not change voice settings', 'bot_voice_invalid')
const areaOf = (name: unknown) => BOT_VOICE_AREAS.find((area) => area === name)
const reserveQuery = (area: (typeof BOT_VOICE_AREAS)[number], version: unknown) =>
  reserveAreaVersion(area, version) ? '&reserveVersion=1' : ''

const botPath = (teamId: string, botId: string) =>
  `/mexerica-voice/bots/${encodeURIComponent(botId)}?${teamQuery(teamId)}`

function areaRoute(team: unknown, bot: unknown, areaName: unknown, version: unknown) {
  const teamId = areaText(team)
  const botId = areaText(bot)
  const area = areaOf(areaName)

  if (!teamId || !botId || !area) throw invalid()
  const path = `/mexerica-voice/bots/${encodeURIComponent(botId)}/settings/${area}?${teamQuery(teamId)}${reserveQuery(area, version)}`

  return { area, path }
}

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
  'mexerica:botVoiceArea': async (
    _e: unknown,
    team: unknown,
    bot: unknown,
    area: unknown,
    version?: unknown,
  ) => voiceRequest('GET', areaRoute(team, bot, area, version).path, undefined, 200),
  'mexerica:botVoiceAreaList': async (
    _e: unknown,
    team: unknown,
    areaName: unknown,
    bots: unknown,
    version?: unknown,
  ) => {
    const teamId = areaText(team)
    const area = areaOf(areaName)

    if (
      !teamId ||
      !area ||
      !Array.isArray(bots) ||
      bots.length > 50 ||
      bots.some((bot) => !areaText(bot))
    )
      throw invalid()
    if (!bots.length) return { bots: {} }

    return voiceRequest(
      'GET',
      `/mexerica-voice/bots/settings/${area}?${teamQuery(teamId)}&ids=${bots.map(encodeURIComponent).join(',')}${reserveQuery(area, version)}`,
      undefined,
      200,
    )
  },
  'mexerica:saveBotVoiceArea': async (
    _e: unknown,
    team: unknown,
    bot: unknown,
    areaName: unknown,
    body: unknown,
    version?: unknown,
  ) => {
    const { area, path } = areaRoute(team, bot, areaName, version)
    const change = areaChangeBody(area, body, version)

    if (!change) throw invalid()

    return voiceRequest('PATCH', path, change, 200)
  },
  'mexerica:saveBotVoiceAreaBatch': async (
    _e: unknown,
    team: unknown,
    areaName: unknown,
    body: unknown,
    version?: unknown,
  ) => {
    const teamId = areaText(team)
    const area = areaOf(areaName)

    if (!teamId || !area) throw invalid()
    const batch = areaBatchBody(area, body, version)

    if (!batch) throw invalid()

    return voiceRequest(
      'POST',
      `/mexerica-voice/bots/settings/${area}/batch?${teamQuery(teamId)}${reserveQuery(area, version)}`,
      batch,
      200,
    )
  },
}
