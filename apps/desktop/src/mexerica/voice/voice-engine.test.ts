import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  liveVoiceState,
  saveVoiceEngine,
  savedVoiceEngine,
  shownVoiceEngine,
} from './voice-engine.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'

const offer: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: [],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
  relay: { protocol: 1, providers: ['openai', 'google'], maxCallSeconds: 1800, silenceChoices: [] },
}
const key = (provider: VoiceKey['provider'], status: VoiceKey['status'] = 'ok'): VoiceKey => ({
  provider,
  last4: 'abcd',
  status,
  checkedAt: '2026-12-05T12:00:00.000Z',
})

function memory() {
  const items = new Map<string, string>()

  return {
    getItem: (name: string) => items.get(name) ?? null,
    setItem: (name: string, value: string) => void items.set(name, value),
  }
}

test('the engine is saved per account, and only a known provider is read back', () => {
  const storage = memory()

  saveVoiceEngine('u1', 'google', storage)
  assert.equal(savedVoiceEngine('u1', storage), 'google')
  assert.equal(savedVoiceEngine('u2', storage), null)
  storage.setItem('mexerica.voice.engine.u2', 'elsewhere')
  assert.equal(savedVoiceEngine('u2', storage), null)
})

test('the engine shown is the pick while offered, else the call provider, else a working key', () => {
  const offered = offer.keys

  assert.equal(shownVoiceEngine(offered, 'xai', [], 'openai'), 'xai')
  assert.equal(shownVoiceEngine(['openai'], 'xai', [], undefined), 'openai')
  assert.equal(shownVoiceEngine(offered, null, [key('xai')], 'google'), 'google')
  assert.equal(shownVoiceEngine(offered, null, [key('openai', 'invalid'), key('xai')]), 'xai')
  assert.equal(shownVoiceEngine(offered, null, undefined), 'openai')
  assert.equal(shownVoiceEngine([], 'openai', undefined), undefined)
})

test('live voice says what is missing: the server, then unread keys, then the engine, then its key; any working key is ready, as the chat button calls it', () => {
  assert.equal(liveVoiceState({ ...offer, relay: undefined }, [key('openai')], 'openai'), 'off')
  assert.equal(liveVoiceState(offer, undefined, 'openai'), 'keys-unread')
  assert.equal(liveVoiceState(offer, [key('openai')], 'xai'), 'ready')
  assert.equal(liveVoiceState(offer, [], 'xai'), 'engine')
  assert.equal(
    liveVoiceState({ ...offer, relay: { ...offer.relay!, providers: ['openai'] } }, [], 'google'),
    'engine',
  )
  assert.equal(liveVoiceState(offer, [key('google', 'invalid')], 'google'), 'key')
  assert.equal(liveVoiceState(offer, [key('openai')], 'google'), 'ready')
  assert.equal(liveVoiceState(offer, [], 'google'), 'key')
  assert.equal(liveVoiceState(offer, [key('google')], 'google'), 'ready')
})
