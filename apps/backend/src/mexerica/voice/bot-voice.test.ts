import { describe, expect, test } from 'bun:test'

import { botVoiceBadge, DEFAULT_BOT_VOICE, savedBotVoice, sentBotVoice } from './bot-voice'
import { READ_ALOUD_KEPT } from './test-doubles'
import { voiceCapabilities } from './capabilities'

import type { BotVoice } from './bot-voice'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'

const settings: MexericaVoiceSettings = {
  enabled: true,
  realtime: true,
  tts: true,
  stt: false,
  maxCallSeconds: 1800,
  silenceSeconds: 60,
  silenceMaxSeconds: 300,
  maxCalls: 20,
  maxCallsPerPerson: 1,
  botVoice: true,
  realtimeProviders: ['openai', 'google'],
}
const withRelay = voiceCapabilities(settings, READ_ALOUD_KEPT)!
const openaiCalls = voiceCapabilities(
  { ...settings, realtimeProviders: undefined },
  READ_ALOUD_KEPT,
)!
const withoutRelay = voiceCapabilities({ ...settings, realtime: false }, READ_ALOUD_KEPT)!

type Own = Extract<BotVoice, { mode: 'custom' }>

const custom = (live: object, speaks = true) =>
  sentBotVoice(
    { mode: 'custom', speaks, readAloud: { provider: 'device' }, live },
    withRelay,
  ) as Own
const ok = (provider: string) => ({ provider, status: 'ok' as const })

describe('a Bot voice sent by an app', () => {
  test('the account default and a choice of its own are kept as sent', () => {
    expect(sentBotVoice({ mode: 'default', speaks: false }, withRelay)).toEqual({
      mode: 'default',
      speaks: false,
    })
    expect(
      sentBotVoice(
        {
          mode: 'custom',
          speaks: true,
          readAloud: { provider: 'device', voice: 'Luciana' },
          live: { enabled: true, provider: 'openai', voice: 'marin' },
        },
        withRelay,
      ),
    ).toEqual({
      mode: 'custom',
      speaks: true,
      readAloud: { provider: 'device', voice: 'Luciana' },
      live: { enabled: true, provider: 'openai', voice: 'marin' },
    })
  })

  test('a live conversation turned off keeps no provider', () => {
    expect(custom({ enabled: false, provider: 'openai', voice: 'marin' }).live).toEqual({
      enabled: false,
    })
  })

  test('a read-aloud provider is checked against its listed models and voices', () => {
    const sent = { mode: 'custom', speaks: true, live: { enabled: false } }

    expect(
      (sentBotVoice({ ...sent, readAloud: { provider: 'xai', voice: 'ara' } }, withRelay) as Own)
        .readAloud,
    ).toEqual({ provider: 'xai', model: null, voice: 'ara' })
    expect(() =>
      sentBotVoice({ ...sent, readAloud: { provider: 'xai', voice: 'nobody' } }, withRelay),
    ).toThrow()
  })

  test.each([
    ['no mode', { speaks: true }],
    ['an unknown mode', { mode: 'loud', speaks: true }],
    ['no speaks', { mode: 'default' }],
    ['speaks as text', { mode: 'default', speaks: 'yes' }],
    [
      'an unknown read-aloud provider',
      { mode: 'custom', speaks: true, readAloud: { provider: 'acme' }, live: { enabled: false } },
    ],
    [
      'a model for the device voice',
      {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'device', model: 'x' },
        live: { enabled: false },
      },
    ],
    [
      'a device voice name with a line break',
      {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'device', voice: 'a\nb' },
        live: { enabled: false },
      },
    ],
    [
      'a device voice name too long',
      {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'device', voice: 'a'.repeat(201) },
        live: { enabled: false },
      },
    ],
    [
      'a live provider without calls',
      {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'device' },
        live: { enabled: true, provider: 'xai' },
      },
    ],
    [
      'an unknown live voice',
      {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'device' },
        live: { enabled: true, provider: 'openai', voice: 'nobody' },
      },
    ],
    [
      'an unknown live model',
      {
        mode: 'custom',
        speaks: true,
        readAloud: { provider: 'device' },
        live: { enabled: true, provider: 'google', model: 'tts-1' },
      },
    ],
    ['live without enabled', { mode: 'custom', speaks: true, readAloud: { provider: 'device' } }],
  ])('%s is refused', (_, sent) => {
    expect(() => sentBotVoice(sent, withRelay)).toThrow(
      expect.objectContaining({ status: 422 }) as Error,
    )
  })

  test('a live provider the server does not offer for calls is refused', () => {
    const google = {
      mode: 'custom',
      speaks: true,
      readAloud: { provider: 'device' },
      live: { enabled: true, provider: 'google' },
    }

    expect(openaiCalls.relay?.providers).toEqual(['openai'])
    expect(() => sentBotVoice(google, openaiCalls)).toThrow(
      expect.objectContaining({ status: 422 }) as Error,
    )
    expect(() => sentBotVoice(google, withoutRelay)).toThrow(
      expect.objectContaining({ status: 422 }) as Error,
    )
    expect(sentBotVoice(google, withRelay)).toMatchObject({ live: { provider: 'google' } })
  })

  test('a read-aloud provider the server does not offer is refused', () => {
    const offer = { ...withRelay, tts: [] }

    expect(() =>
      sentBotVoice(
        {
          mode: 'custom',
          speaks: true,
          readAloud: { provider: 'openai' },
          live: { enabled: false },
        },
        offer,
      ),
    ).toThrow()
  })
})

describe('a saved Bot voice', () => {
  test('nothing saved follows the account and speaks', () => {
    expect(savedBotVoice(undefined, withRelay)).toEqual(DEFAULT_BOT_VOICE)
  })

  test('a part this build no longer knows falls back to the default, keeping whether it speaks', () => {
    const saved = {
      mode: 'custom',
      speaks: false,
      readAloud: { provider: 'device' },
      live: { enabled: true, provider: 'openai', voice: 'retired-voice' },
    }

    expect(savedBotVoice(saved, withRelay)).toEqual({ mode: 'default', speaks: false })
  })

  test('a live provider the server stopped offering is kept, and the Bot only reads aloud', () => {
    const saved = {
      mode: 'custom',
      speaks: true,
      readAloud: { provider: 'device' },
      live: { enabled: true, provider: 'google' },
    }
    const read = savedBotVoice(saved, openaiCalls)

    expect(read).toMatchObject({ mode: 'custom', live: { enabled: true, provider: 'google' } })
    expect(botVoiceBadge(read, openaiCalls, [ok('google'), ok('openai')])).toBe('read-aloud')
  })
})

describe('the Bot voice badge', () => {
  const live = custom({ enabled: true, provider: 'openai' })

  test('a Bot that does not speak has no voice', () => {
    expect(botVoiceBadge(custom({ enabled: false }, false), withRelay, [ok('openai')])).toBe('none')
    expect(botVoiceBadge({ mode: 'default', speaks: false }, withRelay, [ok('openai')])).toBe(
      'none',
    )
  })

  test('without calls on the server every Bot that speaks only reads aloud', () => {
    expect(botVoiceBadge(live, withoutRelay, [ok('openai')])).toBe('read-aloud')
    expect(botVoiceBadge(DEFAULT_BOT_VOICE, withoutRelay, [ok('openai')])).toBe('read-aloud')
    expect(botVoiceBadge(live, undefined, [ok('openai')])).toBe('read-aloud')
  })

  test("without the payer's working key the Bot only reads aloud", () => {
    expect(botVoiceBadge(live, withRelay, [])).toBe('read-aloud')
    expect(botVoiceBadge(live, withRelay, [{ provider: 'openai', status: 'invalid' }])).toBe(
      'read-aloud',
    )
    expect(botVoiceBadge(live, withRelay, [ok('google')])).toBe('read-aloud')
  })

  test('with its live conversation off the Bot only reads aloud', () => {
    expect(botVoiceBadge(custom({ enabled: false }), withRelay, [ok('openai')])).toBe('read-aloud')
  })

  test("with everything in place it has live conversation, the account default with any payer's provider", () => {
    expect(botVoiceBadge(live, withRelay, [ok('openai')])).toBe('live')
    expect(botVoiceBadge(DEFAULT_BOT_VOICE, withRelay, [ok('google')])).toBe('live')
    expect(botVoiceBadge(DEFAULT_BOT_VOICE, withRelay, [ok('xai')])).toBe('read-aloud')
  })

  test('the account default counts as live only with a provider the server offers for calls', () => {
    expect(botVoiceBadge(DEFAULT_BOT_VOICE, openaiCalls, [ok('google')])).toBe('read-aloud')
    expect(botVoiceBadge(DEFAULT_BOT_VOICE, openaiCalls, [ok('openai')])).toBe('live')
  })
})
