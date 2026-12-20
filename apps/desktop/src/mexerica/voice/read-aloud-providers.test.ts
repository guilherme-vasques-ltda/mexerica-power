import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isVoiceKeyOwnerRequest, parseVoiceCapabilities, parseVoiceKeys } from './contract.ts'
import { readAloudVoice } from './read-aloud-voice.ts'

const offer = {
  version: 1,
  call: [],
  keys: ['google', 'xai', 'elevenlabs'],
  realtime: [],
  tts: ['google', 'xai', 'elevenlabs'],
  stt: [],
  speechVoices: ['google', 'xai', 'elevenlabs'],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const key = {
  provider: 'elevenlabs',
  last4: 'WXYZ',
  status: 'ok',
  checkedAt: '2026-12-05T12:00:00.000Z',
} as const

test('ElevenLabs reads aloud where the server offers it; an older server without it keeps the others', () => {
  const older = { ...offer, keys: ['google', 'xai'], tts: ['google', 'xai'], speechVoices: [] }

  assert.deepEqual(parseVoiceCapabilities({ voice: offer }), offer)
  assert.deepEqual(parseVoiceCapabilities({ voice: older }), older)
})

test('an ElevenLabs key is shown, tested and removed like the others', () => {
  assert.deepEqual(parseVoiceKeys({ keys: [key] }), [key])
  assert.equal(isVoiceKeyOwnerRequest('DELETE', '/mexerica-voice/keys/elevenlabs'), true)
})

test('ElevenLabs reads only while offered and with a working key', () => {
  const voice = parseVoiceCapabilities({ voice: offer })
  const older = parseVoiceCapabilities({ voice: { ...offer, tts: ['google'] } })

  assert.equal(readAloudVoice('elevenlabs', voice, [key]), 'elevenlabs')
  assert.equal(readAloudVoice('elevenlabs', voice, [{ ...key, status: 'invalid' }]), 'device')
  assert.equal(readAloudVoice('elevenlabs', older, [key]), 'device')
})
