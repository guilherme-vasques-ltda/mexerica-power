import { fixtureReserve } from './reserve-data'

import type { VersionedBatch, VersionedChange } from '../../shared/mexerica/voice/bot-area-wire'
import type {
  Area,
  ReadAloud,
  ReadReserveView,
  Values,
} from '../../shared/mexerica/voice/bot-voice-areas'

export const areaOffer = {
  version: 1,
  maxBots: 50,
  dictationModels: {
    openai: 'gpt-transcribe',
    google: 'gemini-3.5-transcribe',
    xai: 'grok-voice-transcribe-2.0',
    elevenlabs: 'scribe_v3',
    deepgram: 'nova-3',
  },
  tools: { translation: true },
  tuning: {
    readAloud: [
      {
        provider: 'elevenlabs',
        controls: {
          stability: { min: 0, max: 1, step: 0.01 },
          similarity: { min: 0, max: 1, step: 0.01 },
        },
      },
      {
        provider: 'google',
        controls: {
          tone: { values: ['natural', 'calm', 'animated', 'formal'] },
          pace: { values: ['slow', 'normal', 'fast'] },
        },
      },
    ],
    live: [
      {
        provider: 'openai',
        controls: {
          tone: { values: ['natural', 'calm', 'animated', 'formal'] },
          pace: { values: ['slow', 'normal', 'fast'] },
        },
      },
    ],
  },
}

export function botAreaHandlers(ids: string[], fail: boolean, reserveActive = false) {
  const startingValues: Values = {
    readAloud: {
      enabled: true,
      choice: {
        provider: 'elevenlabs',
        model: 'eleven_v4_turbo',
        voice: 'FixtureVoice0001',
        tuning: { stability: 0.5, similarity: 0.75 },
      },
    },
    live: {
      enabled: true,
      choice: {
        provider: 'openai',
        model: 'gpt-live-1.2',
        voice: 'marin',
        tone: 'natural',
        pace: 'normal',
      },
      silenceSeconds: 60,
    },
    tools: { transcription: true, translation: true },
  }
  const picks = new Map<string, Partial<Values>>([
    [
      'b2',
      {
        readAloud: {
          enabled: true,
          choice: { provider: 'google', model: 'gemini-3.8-flash-tts', voice: 'Puck' },
        },
        live: {
          enabled: true,
          choice: { provider: 'google', model: 'gemini-live-1', voice: 'Zephyr' },
          silenceSeconds: 60,
        },
      },
    ],
    [
      'b3',
      {
        readAloud: {
          enabled: true,
          choice: { provider: 'google', model: 'gemini-3.8-flash-tts', voice: 'Charon' },
        },
        live: {
          enabled: true,
          choice: { provider: 'openai', model: 'gpt-live-1.2', voice: 'alloy' },
          silenceSeconds: 60,
        },
      },
    ],
    [
      'b4',
      {
        readAloud: {
          enabled: true,
          choice: { provider: 'elevenlabs', model: 'eleven_v4_turbo', voice: 'FixtureVoice0002' },
        },
        live: { enabled: false, choice: null },
      },
    ],
    [
      'b5',
      {
        readAloud: {
          enabled: true,
          choice: { provider: 'google', model: 'gemini-3.8-flash-tts', voice: 'Kore' },
        },
        live: {
          enabled: true,
          choice: { provider: 'openai', model: 'gpt-live-1.2', voice: 'cedar' },
          silenceSeconds: 60,
        },
        tools: { transcription: false, translation: false },
      },
    ],
  ])
  const clearedValues: Values = {
    readAloud: { enabled: true, choice: null },
    live: { enabled: true, choice: null },
    tools: { transcription: false, translation: false },
  }
  const stored = new Map<string, { actual: Values[Area] | null; revision: string }>()
  const reserves = new Map<string, ReadReserveView>()

  if (reserveActive && ids[0]) reserves.set(ids[0], fixtureReserve)
  let rev = 0

  function view(botId: string, area: Area, version?: unknown) {
    const current = stored.get(`${botId}:${area}`)
    const actual = current ? current.actual : (picks.get(botId)?.[area] ?? startingValues[area])

    return {
      value: actual ?? clearedValues[area],
      revision: current?.revision ?? 'initial',
      inherited: actual === null,
      ...(area === 'readAloud' && version === 1 && { reserve: reserves.get(botId) ?? null }),
    }
  }

  function save(
    botId: string,
    area: Area,
    { value, ifRevision, reserve }: VersionedChange<Area>,
    version?: unknown,
  ) {
    if (!ids.includes(botId)) throw new Error('not_found')
    const current = view(botId, area)

    if (current.revision !== ifRevision) throw new Error('bot_voice_conflict')
    const before = current.inherited ? null : current.value
    const beforeReserve = reserves.get(botId)
    const next = value === undefined ? before : value

    if (area === 'readAloud') {
      if (version === 1 && reserve !== undefined) {
        if (reserve) {
          const primary = next as ReadAloud | null

          if (!primary?.enabled || primary.choice?.provider !== reserve.primaryProvider)
            throw new Error('voice_reserve_invalid')
          reserves.set(botId, {
            primaryProvider: reserve.primaryProvider,
            choice: reserve.choice,
            active: true,
            noticeVersion: reserve.acceptedNoticeVersion,
          })
        } else reserves.delete(botId)
      } else if (
        beforeReserve &&
        value !== undefined &&
        JSON.stringify(before) !== JSON.stringify(next)
      ) {
        reserves.set(botId, { ...beforeReserve, active: false })
      }
    }
    stored.set(`${botId}:${area}`, { actual: next, revision: String(++rev) })

    return {
      view: view(botId, area, version),
      before,
      ...(area === 'readAloud' && version === 1 && { beforeReserve: beforeReserve ?? null }),
    }
  }

  return {
    mexericaBotVoiceArea: (_team: unknown, botId: unknown, area: unknown, version?: unknown) =>
      view(botId as string, area as Area, version),
    mexericaBotVoiceAreaList: (
      _team: unknown,
      area: unknown,
      botIds: unknown,
      version?: unknown,
    ) => ({
      bots: Object.fromEntries(
        (botIds as string[])
          .filter((id) => ids.includes(id))
          .map((id) => [id, view(id, area as Area, version)]),
      ),
    }),
    mexericaSaveBotVoiceArea: (
      _team: unknown,
      botId: unknown,
      area: unknown,
      change: unknown,
      version?: unknown,
    ) => save(botId as string, area as Area, change as VersionedChange<Area>, version),
    mexericaSaveBotVoiceAreaBatch: (
      _team: unknown,
      area: unknown,
      body: unknown,
      version?: unknown,
    ) => {
      const { bots, ...fields } = body as VersionedBatch<Area>

      return {
        results: bots.map(({ botId, ifRevision }, index) => {
          if (fail && index === bots.length - 1)
            return { botId, ok: false, code: 'bot_voice_conflict' }
          try {
            return {
              botId,
              ok: true,
              ...save(botId, area as Area, { ...fields, ifRevision }, version),
            }
          } catch (error) {
            return { botId, ok: false, code: (error as Error).message }
          }
        }),
      }
    },
  }
}
