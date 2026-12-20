import { isReserveArea } from '../../shared/mexerica/voice/voice-reserve'

import type {
  AccountReserve,
  ReserveArea,
  ReserveChange,
} from '../../shared/mexerica/voice/voice-reserve'

export const reserveOffer = {
  version: 1,
  noticeVersion: 1,
  readAloud: { primary: ['elevenlabs'], secondary: ['google'] },
  dictation: { primary: ['openai', 'google', 'elevenlabs'], secondary: ['google', 'elevenlabs'] },
}

export const fixtureReserve = {
  primaryProvider: 'elevenlabs',
  choice: { provider: 'google', model: 'gemini-3.8-flash-tts', voice: 'Puck' },
  active: true,
  noticeVersion: 1,
} as const

export function reserveHandlers(active: boolean) {
  let number = 0
  const current: Record<ReserveArea, AccountReserve<ReserveArea>> = {
    readAloud: { value: active ? fixtureReserve : null, revision: '0' },
    dictation: { value: null, revision: '0' },
  }

  return {
    mexericaVoiceReserve: (area: unknown) => (isReserveArea(area) ? current[area] : null),
    mexericaSaveVoiceReserve: (area: unknown, raw: unknown, revision: unknown) => {
      if (!isReserveArea(area) || revision !== current[area].revision)
        throw new Error('bot_voice_conflict')
      const value = raw as ReserveChange<ReserveArea>['value']

      current[area] = {
        revision: String(++number),
        value: value
          ? {
              primaryProvider: value.primaryProvider,
              choice: value.choice,
              active: true,
              noticeVersion: value.acceptedNoticeVersion,
            }
          : null,
      }

      return current[area]
    },
  }
}
