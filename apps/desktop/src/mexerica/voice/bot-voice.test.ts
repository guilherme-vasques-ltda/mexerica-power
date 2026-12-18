import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  botCallProviders,
  botReadAloud,
  botSpeaks,
  offeredBotLive,
  parseBotVoice,
  parseBotVoiceView,
  parseBotVoiceViews,
} from './bot-voice.ts'
import { parseVoiceCapabilities } from './contract.ts'
import { localVoice } from './read-aloud.ts'

import type { VoiceCapabilities, VoiceProvider } from './contract.ts'

const offer = {
  version: 1,
  call: [],
  keys: [],
  realtime: [],
  tts: [],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const own = {
  mode: 'custom',
  speaks: true,
  readAloud: { provider: 'openai', model: 'tts-model', voice: 'alloy' },
  live: { enabled: true, provider: 'google', voice: 'Puck' },
}

test('a voice per Bot shows only where the server announces it', () => {
  assert.equal(parseVoiceCapabilities({ voice: offer })?.botVoice, undefined)
  assert.equal(parseVoiceCapabilities({ voice: { ...offer, botVoice: 1 } })?.botVoice, 1)
  for (const value of [true, '1', 2, null, {}])
    assert.equal(
      parseVoiceCapabilities({ voice: { ...offer, botVoice: value } })?.botVoice,
      undefined,
    )
})

test('an app before the voice per Bot reads the new offer as it did: the field is only added', () => {
  const { botVoice, ...rest } = parseVoiceCapabilities({ voice: { ...offer, botVoice: 1 } }) ?? {}

  assert.equal(botVoice, 1)
  assert.deepEqual(rest, parseVoiceCapabilities({ voice: offer }))
})

test("a Bot's own voice reads as the server sent it", () => {
  assert.deepEqual(parseBotVoiceView({ voice: own, badge: 'live' }), { voice: own, badge: 'live' })
  assert.deepEqual(parseBotVoice({ mode: 'default', speaks: false }), {
    mode: 'default',
    speaks: false,
  })
  assert.deepEqual(
    parseBotVoice({ ...own, readAloud: { provider: 'device', voice: 'Luciana' } })?.readAloud,
    { provider: 'device', voice: 'Luciana' },
  )
})

test('what this app does not know falls back to the account default, never to a guess', () => {
  assert.equal(parseBotVoice({ mode: 'custom' }), null)
  assert.deepEqual(parseBotVoice({ ...own, readAloud: { provider: 'deepgram', voice: 'x' } }), {
    mode: 'default',
    speaks: true,
  })
  assert.deepEqual(parseBotVoice({ ...own, mode: 'cloned' }), { mode: 'default', speaks: true })
  const eleven = { provider: 'elevenlabs', model: 'eleven_v4', voice: 'AccountVoice0001' }

  assert.deepEqual(parseBotVoice({ ...own, readAloud: eleven }), { ...own, readAloud: eleven })
  assert.equal(parseBotVoiceView({ voice: own, badge: 'maybe' }), null)
})

test('the listing keeps only the Bots the server answered for, each one readable', () => {
  assert.deepEqual(
    parseBotVoiceViews({
      bots: { a: { voice: own, badge: 'live' }, b: { voice: {}, badge: 'none' } },
    }),
    { a: { voice: own, badge: 'live' } },
  )
  assert.deepEqual(parseBotVoiceViews(null), {})
  assert.deepEqual(parseBotVoiceViews({ bots: 'all' }), {})
})

test('a Bot that does not speak has no listen button; one without its own voice uses the account', () => {
  assert.equal(botSpeaks({ voice: { mode: 'default', speaks: false }, badge: 'none' }), false)
  assert.equal(botSpeaks(null), true)
  assert.equal(
    botReadAloud({ voice: { mode: 'default', speaks: true }, badge: 'read-aloud' }),
    null,
  )
  assert.equal(botReadAloud(null), null)
  assert.deepEqual(botReadAloud(parseBotVoiceView({ voice: own, badge: 'live' })), own.readAloud)
})

test("a Bot's computer voice missing here reads with this computer's usual one", () => {
  const voice = (name: string, lang: string, localService = true) => ({
    name,
    lang,
    localService,
    default: false,
  })
  const pt = voice('Luciana', 'pt-BR')
  const en = voice('Samantha', 'en-US')
  const online = voice('Online', 'en-US', false)

  assert.equal(localVoice([pt, en], 'pt-BR', 'Samantha'), en)
  assert.equal(localVoice([pt, en], 'pt-BR', 'Gone'), pt)
  assert.equal(localVoice([pt, online], 'pt-BR', 'Online'), pt)
})

test("a Bot's calls offer only the providers the server offers for calls now", () => {
  const calls = (providers: VoiceProvider[]) =>
    ({
      ...offer,
      relay: { protocol: 1, providers, maxCallSeconds: 1800, silenceChoices: [] },
    }) as VoiceCapabilities

  assert.deepEqual(botCallProviders(calls(['openai'])), ['openai'])
  assert.deepEqual(botCallProviders(calls(['openai', 'google'])), ['openai', 'google'])
  assert.deepEqual(botCallProviders(offer as VoiceCapabilities), [])
})

test('a live provider the server stopped offering moves to one it offers, or turns off', () => {
  const google = { enabled: true, provider: 'google', voice: 'Puck' } as const

  assert.deepEqual(offeredBotLive(google, ['openai', 'google']), google)
  assert.deepEqual(offeredBotLive(google, ['openai']), { enabled: true, provider: 'openai' })
  assert.deepEqual(offeredBotLive(google, []), { enabled: false })
  assert.deepEqual(offeredBotLive({ enabled: false }, []), { enabled: false })
})
