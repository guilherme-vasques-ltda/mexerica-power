import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QueryClient } from '@tanstack/react-query'

import {
  LIVE_CALL_PROVIDERS,
  liveCallKeyRevision,
  liveCallOptionsKey,
  liveCallOptionsRoot,
  liveCallProviders,
  parseRealtimeOptions,
  pickedChoice,
  pickedProvider,
} from './realtime-contract.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'

const offer: VoiceCapabilities = {
  version: 1,
  call: ['realtime'],
  keys: ['openai', 'google', 'xai'],
  realtime: ['openai'],
  tts: [],
  stt: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const key = (provider: VoiceKey['provider'], status: VoiceKey['status']): VoiceKey => ({
  provider,
  last4: 'abcd',
  status,
  checkedAt: '2026-12-05T12:00:00.000Z',
})

test('live call settings show only where the server offers live calls and the key works', () => {
  assert.deepEqual(liveCallProviders(offer, [key('openai', 'ok')]), ['openai'])
  assert.deepEqual(liveCallProviders(offer, [key('openai', 'invalid')]), [])
  assert.deepEqual(liveCallProviders(offer, [key('google', 'ok')]), [])
  assert.deepEqual(liveCallProviders({ ...offer, call: [] }, [key('openai', 'ok')]), [])
  // A provider the server offers but this app cannot call is never shown, even with a good key.
  assert.deepEqual(LIVE_CALL_PROVIDERS, ['openai'])
  assert.deepEqual(
    liveCallProviders({ ...offer, realtime: ['google', 'openai', 'xai'] }, [
      key('google', 'ok'),
      key('xai', 'ok'),
      key('openai', 'ok'),
    ]),
    ['openai'],
  )
  assert.deepEqual(liveCallProviders({ ...offer, realtime: ['google'] }, [key('google', 'ok')]), [])
  // A server from before live calls has no offer at all.
  assert.deepEqual(liveCallProviders(null, [key('openai', 'ok')]), [])
})

test('options keep only well-formed ids and fall back to the first when the default is unknown', () => {
  const options = parseRealtimeOptions({
    options: {
      provider: 'openai',
      models: ['gpt-realtime-2.1', 'bad model', 7],
      defaultModel: 'gone',
      voices: ['marin', 'cedar'],
      defaultVoice: 'cedar',
    },
  })

  assert.deepEqual(options, {
    provider: 'openai',
    models: ['gpt-realtime-2.1'],
    defaultModel: 'gpt-realtime-2.1',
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
    options: { provider: 'openai', models: ['m2', 'm1'], defaultModel: 'm2', voices: ['v1', 'v2'] },
  })

  assert.deepEqual(pickedChoice(options, { model: 'm1', voice: 'v2' }), {
    model: 'm1',
    voice: 'v2',
  })
  assert.deepEqual(pickedChoice(options, { model: 'old', voice: 'gone' }), {
    model: 'm2',
    voice: 'v1',
  })
  assert.equal(pickedProvider(['openai'], { provider: 'google' }), 'openai')
  assert.equal(pickedProvider([], {}), undefined)
})

test('a key saved or removed reads the live call models again, even for the same provider', async () => {
  const client = new QueryClient()
  const root = ['user', 'u1', 'mexerica-voice'] as const
  let models = ['gpt-realtime-old-key']
  const read = () =>
    client.fetchQuery({
      queryKey: liveCallOptionsKey(root, 'openai'),
      queryFn: () => [...models],
      staleTime: 24 * 60 * 60 * 1000,
    })

  assert.deepEqual(await read(), ['gpt-realtime-old-key'])
  models = ['gpt-realtime-new-key']
  assert.deepEqual(await read(), ['gpt-realtime-old-key'])
  await client.invalidateQueries({ queryKey: liveCallOptionsRoot(root) })
  assert.deepEqual(await read(), ['gpt-realtime-new-key'])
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
  const fresh = read([again], () => Promise.resolve(['gpt-realtime-new-key']))

  firstAnswer.resolve(['gpt-realtime-old-key'])
  assert.deepEqual(await pending, ['gpt-realtime-old-key'])
  assert.deepEqual(await fresh, ['gpt-realtime-new-key'])
  assert.deepEqual(await read([again], () => Promise.resolve(['never-read'])), [
    'gpt-realtime-new-key',
  ])
  assert.equal(liveCallKeyRevision([{ ...again, status: 'invalid' }], 'openai'), undefined)
  client.clear()
})
