// A Bot's audio tools with everything in memory: keys, choices, the day's use and the Bot's files.
import { AUDIO_CHOICE_OFF } from './choice'

import type { AudioToolsChoice } from './choice'
import type { AudioModuleDeps } from './module'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { StoredVoiceKey } from '../keys'

export const MAKER = 'maker-user'
export const TEAMMATE = 'teammate-user'
export const BOT = { teamId: 'team-1', sessionId: 'bot-1', userId: MAKER }

export const audioSettings: MexericaVoiceSettings = {
  enabled: true,
  realtime: false,
  tts: false,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 0,
  maxCallsPerPerson: 1,
  audioTools: true,
  audioToolsDailyLimit: 3,
}

export const allTools: AudioToolsChoice = {
  enabled: true,
  tools: ['speech', 'sound_effects', 'clean_audio'],
  skill: true,
  bots: { mode: 'all', except: [] },
}

export const turnOf = (userId: string, sessionId = BOT.sessionId) =>
  ({ sessionId, teamId: BOT.teamId, userId }) as PreviewToolContext

export const MP3 = new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3])

/** The provider answers with a little audio, or with `status` when given. */
export function audioDeps(overrides: Partial<AudioModuleDeps> = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  const saved: { name: string; bytes: Uint8Array }[] = []
  const keys = new Map<string, StoredVoiceKey>()
  const choices = new Map<string, AudioToolsChoice>()
  const usage = new Map<string, { count: number; byTool: Record<string, number> }>()
  let status = 200

  keys.set(`${MAKER}:elevenlabs`, {
    userId: MAKER,
    provider: 'elevenlabs',
    secret: { v: 1, alg: 'A256GCM', keyId: 't', iv: '', authTag: '', ciphertext: 'el-fixture' },
    revision: 'r1',
    last4: 'ture',
    status: 'ok',
    checkedAt: new Date(),
    updatedAt: new Date(),
  })
  choices.set(`${MAKER}:elevenlabs`, allTools)
  const deps: AudioModuleDeps = {
    settings: () => audioSettings,
    storageOn: () => true,
    bot: (sessionId, teamId) =>
      Promise.resolve(sessionId === BOT.sessionId && teamId === BOT.teamId ? BOT : null),
    choices: {
      read: (userId, service) =>
        Promise.resolve(choices.get(`${userId}:${service}`) ?? AUDIO_CHOICE_OFF),
    },
    speechChoices: { saved: () => Promise.resolve({}) },
    usage: {
      reserve: (bot, day, limit) => {
        const row = usage.get(`${bot.botId}:${day}`) ?? { count: 0, byTool: {} }

        if (row.count >= limit) return Promise.resolve(false)
        usage.set(`${bot.botId}:${day}`, { ...row, count: row.count + 1 })

        return Promise.resolve(true)
      },
      settle: (botId, day, tool, ok) => {
        const row = usage.get(`${botId}:${day}`)!

        if (ok) row.byTool[tool] = (row.byTool[tool] ?? 0) + 1
        else row.count--

        return Promise.resolve()
      },
    },
    keys: {
      get: (userId, provider) => Promise.resolve(keys.get(`${userId}:${provider}`) ?? null),
      mark: (userId, provider, revision, next) => {
        const entry = keys.get(`${userId}:${provider}`)

        if (entry?.revision !== revision) return Promise.resolve(false)
        keys.set(`${userId}:${provider}`, { ...entry, status: next })

        return Promise.resolve(true)
      },
    },
    sealer: { open: (envelope) => envelope.ciphertext },
    upstream: (url, init) => {
      calls.push({ url, init })
      if (url.includes('/v2/voices'))
        return Promise.resolve(
          Response.json({ voices: [{ voice_id: 'VoiceAbc123', name: 'Ana' }] }),
        )

      return Promise.resolve(new Response(status === 200 ? MP3 : null, { status }))
    },
    now: () => new Date('2026-12-18T12:00:00Z'),
    dailyLimit: () => 3,
    save: (_bot, audio) => {
      saved.push(audio)

      return Promise.resolve({
        file: { id: `f${String(saved.length)}`, folder: 'gerados/audio', name: audio.name },
        url: 'https://files.example/ticket',
        expiresAt: '2026-12-18T12:10:00.000Z',
      })
    },
    recording: () => Promise.resolve({ bytes: MP3, contentType: 'audio/mpeg' }),
    ...overrides,
  }

  return {
    deps,
    calls,
    saved,
    keys,
    choices,
    usage,
    answer: (next: number) => {
      status = next
    },
  }
}
