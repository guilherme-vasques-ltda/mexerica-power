import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QueryClient } from '@tanstack/react-query'

import {
  LIVE_CALL_PROVIDERS,
  liveCallKeyRevision,
  liveCallBlocker,
  liveCallOptionsKey,
  liveCallOptionsRoot,
  liveCallProviders,
  parseRealtimeOptions,
  pickedChoice,
  pickedProvider,
  pickedSilence,
} from './realtime-contract.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'

const relay = { protocol: 1, providers: ['openai'], maxCallSeconds: 1800, silenceChoices: [30] }
const offer: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
  relay: { ...relay, providers: ['openai'] },
}
const key = (provider: VoiceKey['provider'], status: VoiceKey['status']): VoiceKey => ({
  provider,
  last4: 'abcd',
  status,
  checkedAt: '2026-12-05T12:00:00.000Z',
})
const relayOf = (providers: VoiceKey['provider'][]) => ({
  ...offer,
  relay: { ...relay, providers },
})

test('the live voice button says what is missing: the server offer first, then a working key', () => {
  assert.equal(liveCallBlocker(null, undefined), 'off')
  assert.equal(liveCallBlocker({ ...offer, relay: undefined }, [key('openai', 'ok')]), 'off')
  assert.equal(liveCallBlocker(relayOf(['xai']), [key('xai', 'ok')]), 'off')
  assert.equal(liveCallBlocker(offer, undefined), 'keys-unread')
  assert.equal(liveCallBlocker(offer, []), 'key')
  assert.equal(liveCallBlocker(offer, [key('openai', 'invalid')]), 'key')
  assert.equal(liveCallBlocker(offer, [key('google', 'ok')]), 'key')
  assert.equal(liveCallBlocker(offer, [key('openai', 'ok')]), null)
})

test('live call settings show only where the server carries live calls and the key works', () => {
  assert.deepEqual(liveCallProviders(offer, [key('openai', 'ok')]), ['openai'])
  assert.deepEqual(liveCallProviders(offer, [key('openai', 'invalid')]), [])
  // Google is placed by this app, but this server does not carry it.
  assert.deepEqual(liveCallProviders(offer, [key('google', 'ok')]), [])
  // A server without the relay shows no call, whatever else it offers.
  assert.deepEqual(
    liveCallProviders({ ...offer, relay: undefined, call: ['realtime'], realtime: ['openai'] }, [
      key('openai', 'ok'),
    ]),
    [],
  )
  // A provider the server offers but this app cannot call is never shown, even with a good key.
  assert.deepEqual(LIVE_CALL_PROVIDERS, ['openai', 'google'])
  assert.deepEqual(
    liveCallProviders(relayOf(['google', 'openai', 'xai']), [
      key('google', 'ok'),
      key('xai', 'ok'),
      key('openai', 'ok'),
    ]),
    ['google', 'openai'],
  )
  assert.deepEqual(liveCallProviders(relayOf(['google']), [key('google', 'ok')]), ['google'])
  assert.deepEqual(liveCallProviders(relayOf(['google']), [key('google', 'invalid')]), [])
  assert.deepEqual(liveCallProviders(relayOf(['google']), [key('openai', 'ok')]), [])
  // A server from before live calls has no offer at all.
  assert.deepEqual(liveCallProviders(null, [key('openai', 'ok')]), [])
})

test('the silence picked stays while the server still offers it; else the server decides', () => {
  assert.equal(pickedSilence([30, 60, 120], { silenceSeconds: 120 }), 120)
  assert.equal(pickedSilence([30, 60], { silenceSeconds: 120 }), undefined)
  assert.equal(pickedSilence(undefined, { silenceSeconds: 30 }), undefined)
  assert.equal(pickedSilence([30], {}), undefined)
})

test('the default voice is the one the server picks, among all 38 GPT-Live voices or the Gemini ones', () => {
  const voices = [
    'marin',
    'cedar',
    'alloy',
    'ash',
    'ballad',
    'coral',
    'echo',
    'sage',
    'shimmer',
    'verse',
    'pearl',
    'quartz',
    'ripple',
    'halo',
    'vesper',
    'willow',
    'stone',
    'gleam',
    'meridian',
    'bossa',
    'tempo',
    'beacon',
    'delta',
    'cinder',
    'calandria',
    'compas',
    'hornero',
    'luciernaga',
    'destello',
    'nuri',
    'juni',
    'flitz',
    'brise',
    'sillage',
    'nira',
    'harema',
    'shida',
    'noeul',
  ]
  const openai = parseRealtimeOptions({
    options: {
      provider: 'openai',
      models: ['gpt-live-1.1', 'gpt-live-1'],
      defaultModel: 'gpt-live-1.1',
      voices,
      defaultVoice: 'marin',
    },
  })

  assert.equal(openai.voices.length, 38)
  assert.deepEqual(openai.voices, voices)
  assert.equal(openai.defaultVoice, 'marin')
  assert.deepEqual(
    parseRealtimeOptions({
      options: {
        provider: 'google',
        models: ['gemini-4-live', 'gemini-3.8-live'],
        defaultModel: 'gemini-4-live',
        voices: ['Zephyr', 'Kore', 'Puck'],
        defaultVoice: 'Kore',
      },
    }),
    {
      provider: 'google',
      models: ['gemini-4-live', 'gemini-3.8-live'],
      defaultModel: 'gemini-4-live',
      voices: ['Zephyr', 'Kore', 'Puck'],
      defaultVoice: 'Kore',
    },
  )
})

test('options keep only well-formed ids and fall back to the first when the default is unknown', () => {
  const options = parseRealtimeOptions({
    options: {
      provider: 'openai',
      models: ['gpt-live-1.1', 'bad model', 7],
      defaultModel: 'gone',
      voices: ['marin', 'cedar'],
      defaultVoice: 'cedar',
    },
  })

  assert.deepEqual(options, {
    provider: 'openai',
    models: ['gpt-live-1.1'],
    defaultModel: 'gpt-live-1.1',
    voices: ['marin', 'cedar'],
    defaultVoice: 'cedar',
  })
  assert.throws(() =>
    parseRealtimeOptions({ options: { provider: 'other', models: ['a'], voices: ['b'] } }),
  )
  assert.throws(() => parseRealtimeOptions({}))
})

test('a saved model or voice the account no longer lists gives way to the default', () => {
  const options = parseRealtimeOptions({
    options: {
      provider: 'openai',
      models: ['gpt-live-1.2', 'gpt-live-1.1'],
      defaultModel: 'gpt-live-1.2',
      voices: ['v1', 'v2'],
    },
  })

  assert.deepEqual(pickedChoice(options, { model: 'gpt-live-1.1', voice: 'v2' }), {
    model: 'gpt-live-1.1',
    voice: 'v2',
  })
  assert.deepEqual(pickedChoice(options, { model: 'old', voice: 'gone' }), {
    model: 'gpt-live-1.2',
    voice: 'v1',
  })
  assert.equal(pickedChoice(options, {}).model, 'gpt-live-1.2')
  assert.equal(pickedProvider(['openai'], { provider: 'google' }), 'openai')
  assert.equal(pickedProvider([], {}), undefined)
})

test('a key saved or removed reads the live call models again, even for the same provider', async () => {
  const client = new QueryClient()
  const root = ['user', 'u1', 'mexerica-voice'] as const
  let models = ['gpt-live-old-key']
  const read = () =>
    client.fetchQuery({
      queryKey: liveCallOptionsKey(root, 'openai'),
      queryFn: () => [...models],
      staleTime: 24 * 60 * 60 * 1000,
    })

  assert.deepEqual(await read(), ['gpt-live-old-key'])
  models = ['gpt-live-new-key']
  assert.deepEqual(await read(), ['gpt-live-old-key'])
  await client.invalidateQueries({ queryKey: liveCallOptionsRoot(root) })
  assert.deepEqual(await read(), ['gpt-live-new-key'])
  client.clear()
})

test('a key saved again while the first read is still out reads the list of the new key', async () => {
  const client = new QueryClient()
  const root = ['user', 'u1', 'mexerica-voice'] as const
  const first = { ...key('openai', 'ok'), checkedAt: '2026-12-05T12:00:00.000Z' }
  const again = { ...first, checkedAt: '2026-12-05T12:05:00.000Z' }
  const firstAnswer = Promise.withResolvers<string[]>()
  const read = (keys: VoiceKey[], queryFn: () => Promise<string[]>) =>
    client.fetchQuery({
      queryKey: liveCallOptionsKey(root, 'openai', liveCallKeyRevision(keys, 'openai')),
      queryFn,
      staleTime: 24 * 60 * 60 * 1000,
    })

  const pending = read([first], () => firstAnswer.promise)

  await client.invalidateQueries({ queryKey: liveCallOptionsRoot(root) })
  const fresh = read([again], () => Promise.resolve(['gpt-live-new-key']))

  firstAnswer.resolve(['gpt-live-old-key'])
  assert.deepEqual(await pending, ['gpt-live-old-key'])
  assert.deepEqual(await fresh, ['gpt-live-new-key'])
  assert.deepEqual(await read([again], () => Promise.resolve(['never-read'])), ['gpt-live-new-key'])
  assert.equal(liveCallKeyRevision([{ ...again, status: 'invalid' }], 'openai'), undefined)
  client.clear()
})
