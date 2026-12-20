import type { Area, Batch, Change, Values } from '../../src/mexerica/voice/bot-voice-areas'

export const areaOffer = {
  version: 1,
  maxBots: 50,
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

export function botAreaHandlers(ids: string[], fail: boolean) {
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
  let rev = 0

  function view(botId: string, area: Area) {
    const current = stored.get(`${botId}:${area}`)
    const actual = current ? current.actual : (picks.get(botId)?.[area] ?? startingValues[area])

    return {
      value: actual ?? clearedValues[area],
      revision: current?.revision ?? 'initial',
      inherited: actual === null,
    }
  }

  function save(botId: string, area: Area, { value, ifRevision }: Change<Area>) {
    if (!ids.includes(botId)) throw new Error('not_found')
    const current = view(botId, area)

    if (current.revision !== ifRevision) throw new Error('bot_voice_conflict')
    stored.set(`${botId}:${area}`, { actual: value, revision: String(++rev) })

    return { view: view(botId, area), before: current.inherited ? null : current.value }
  }

  return {
    mexericaBotVoiceArea: (_team: unknown, botId: unknown, area: unknown) =>
      view(botId as string, area as Area),
    mexericaBotVoiceAreaList: (_team: unknown, area: unknown, botIds: unknown) => ({
      bots: Object.fromEntries(
        (botIds as string[])
          .filter((id) => ids.includes(id))
          .map((id) => [id, view(id, area as Area)]),
      ),
    }),
    mexericaSaveBotVoiceArea: (_team: unknown, botId: unknown, area: unknown, change: unknown) =>
      save(botId as string, area as Area, change as Change<Area>),
    mexericaSaveBotVoiceAreaBatch: (_team: unknown, area: unknown, body: unknown) => {
      const { bots, value } = body as Batch<Area>

      return {
        results: bots.map(({ botId, ifRevision }, index) =>
          fail && index === bots.length - 1
            ? { botId, ok: false, code: 'bot_voice_conflict' }
            : { botId, ok: true, ...save(botId, area as Area, { value, ifRevision }) },
        ),
      }
    },
  }
}
