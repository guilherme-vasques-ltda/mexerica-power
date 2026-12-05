import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  isSdp,
  LIVE_CALL_PROVIDERS,
  liveCallProviders,
  parseRealtimeOptions,
  parseRealtimeSession,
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

test('the call button shows only where the server offers live calls and the key works', () => {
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

test('the call answer is read strictly, with safe limits when the server sends none', () => {
  const session = parseRealtimeSession({
    session: {
      secret: 'ek_fixture123',
      model: 'gpt-realtime',
      voice: 'marin',
      transport: 'webrtc',
    },
  })

  assert.deepEqual(session.limits, { maxCallSeconds: 1800, silenceSeconds: 60 })
  assert.throws(() =>
    parseRealtimeSession({
      session: { secret: 'ek x', model: 'm', voice: 'v', transport: 'webrtc' },
    }),
  )
  assert.throws(() =>
    parseRealtimeSession({
      session: { secret: 'ek_fixture123', model: 'm', voice: 'v', transport: 'ws' },
    }),
  )
  assert.equal(isSdp('v=0\r\no=- 1 2 IN IP4 127.0.0.1'), true)
  assert.equal(isSdp('<html>'), false)
  assert.equal(isSdp(`v=0${'a'.repeat(70_000)}`), false)
})
