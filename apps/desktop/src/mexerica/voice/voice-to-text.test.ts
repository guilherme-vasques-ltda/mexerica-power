import assert from 'node:assert/strict'
import { test } from 'node:test'

import { voiceToTextProvider } from './voice-to-text.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'

const voice: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: ['openai', 'google'],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const key = (provider: VoiceKey['provider'], status: VoiceKey['status'] = 'ok'): VoiceKey => ({
  provider,
  last4: 'WXYZ',
  status,
  checkedAt: '2026-12-05T12:00:00.000Z',
})

test('dictation goes to the chosen provider only while the server offers it and the key works', () => {
  assert.equal(voiceToTextProvider('openai', voice, [key('openai')]), 'openai')
  assert.equal(voiceToTextProvider('google', voice, [key('openai'), key('google')]), 'google')
})

test('otherwise the server’s own dictation, never a provider nobody picked', () => {
  assert.equal(voiceToTextProvider('server', voice, [key('openai')]), null)
  assert.equal(voiceToTextProvider('xai', voice, [key('xai')]), null)
  assert.equal(voiceToTextProvider('openai', voice, [key('openai', 'invalid')]), null)
  assert.equal(voiceToTextProvider('openai', voice, [key('google')]), null)
  assert.equal(voiceToTextProvider('openai', voice, undefined), null)
  assert.equal(voiceToTextProvider('openai', null, [key('openai')]), null)
  assert.equal(voiceToTextProvider('openai', { ...voice, stt: [] }, [key('openai')]), null)
})
