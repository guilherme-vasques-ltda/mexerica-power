import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { deviceVoiceStore, keyUses, shownLiveCallProvider } from './voice-blocks.ts'

import type { VoiceCapabilities, VoiceKey } from '../contract.ts'

const offer: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: ['google'],
  stt: ['openai', 'xai'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const stored = new Map<string, string>()

Object.assign(globalThis, {
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  },
})
afterEach(() => stored.clear())

const ok = (provider: VoiceKey['provider']): VoiceKey => ({
  provider,
  last4: 'f1x7',
  status: 'ok',
  checkedAt: null,
})

test('a key serves every block its provider does on this server', () => {
  assert.deepEqual(keyUses(offer, 'openai'), ['Dictation'])
  assert.deepEqual(keyUses(offer, 'google'), ['Agent voice'])
  const relay = { protocol: 1, providers: ['openai' as const], audio: [], maxCallSeconds: 1800 }

  assert.deepEqual(keyUses({ ...offer, relay }, 'openai'), ['Dictation', 'Live conversation'])
  assert.deepEqual(keyUses({ ...offer, stt: [] }, 'xai'), [])
  const audioTools = {
    services: ['elevenlabs' as const],
    tools: ['speech' as const],
    dailyLimit: 20,
  }

  assert.deepEqual(keyUses({ ...offer, audioTools }, 'elevenlabs'), ['Audio tools for Agents'])
})

test('the call provider keeps the choice saved before: the call one, then the earlier engine', () => {
  const offered = ['openai', 'google'] as const

  assert.equal(shownLiveCallProvider([...offered], 'u1', undefined), 'openai')
  assert.equal(shownLiveCallProvider([...offered], 'u1', [ok('google')]), 'google')
  stored.set('mexerica.voice.engine.u1', 'google')
  assert.equal(shownLiveCallProvider([...offered], 'u1', [ok('openai')]), 'google')
  stored.set('mexerica.voice.liveCall.u1', JSON.stringify({ provider: 'openai' }))
  assert.equal(shownLiveCallProvider([...offered], 'u1', undefined), 'openai')
  // An engine the server no longer carries for calls is not shown as the call provider.
  stored.clear()
  stored.set('mexerica.voice.engine.u1', 'xai')
  assert.equal(shownLiveCallProvider([...offered], 'u1', undefined), 'openai')
})

test('a computer without voices is told only after the system had time to list them', async () => {
  let voices: unknown[] = []
  const listeners = new Set<() => void>()
  const speech = {
    getVoices: () => voices as SpeechSynthesisVoice[],
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  } as unknown as SpeechSynthesis
  const store = deviceVoiceStore(speech, 5)
  let changes = 0
  const stop = store.subscribe(() => changes++)

  assert.equal(store.count(), null)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(store.count(), 0)
  voices = [{}, {}]
  for (const listener of listeners) listener()
  assert.equal(store.count(), 2)
  assert.ok(changes >= 2)
  stop()
  assert.equal(listeners.size, 0)
  assert.equal(deviceVoiceStore(undefined).count(), 0)
})
