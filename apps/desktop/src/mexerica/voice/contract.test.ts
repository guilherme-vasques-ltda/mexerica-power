import assert from 'node:assert/strict'
import { test } from 'node:test'

import { capabilitiesFromResponse, parseVoiceCapabilities } from './contract.ts'

const offer = {
  version: 1,
  call: [],
  keys: [],
  realtime: [],
  tts: [],
  stt: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}

test('reads the version 1 offer of a server with voice on', () => {
  assert.deepEqual(parseVoiceCapabilities({ voice: offer }), offer)
})

test('a server with voice off or without voice leaves it hidden', () => {
  assert.equal(parseVoiceCapabilities({}), null)
  assert.equal(parseVoiceCapabilities(null), null)
  assert.equal(parseVoiceCapabilities({ voice: { ...offer, version: 2 } }), null)
})

test('a newer server that offers more stays usable with what this app knows', () => {
  const newer = {
    ...offer,
    call: ['speech', 'video'],
    keys: ['openai', 'elevenlabs'],
    tts: ['google', 'elevenlabs'],
    extra: true,
  }

  assert.deepEqual(parseVoiceCapabilities({ voice: newer }), {
    ...offer,
    call: ['speech'],
    keys: ['openai'],
    tts: ['google'],
  })
})

test('an offer without its limits is refused instead of being guessed', () => {
  for (const limits of [
    undefined,
    {},
    { maxCallSeconds: 0, silenceSeconds: 60 },
    { maxCallSeconds: 1800, silenceSeconds: '60' },
  ]) {
    assert.equal(parseVoiceCapabilities({ voice: { ...offer, limits } }), null)
  }
})

test('an old server or a refused sign-in leaves voice hidden, whatever the body', () => {
  assert.equal(capabilitiesFromResponse(404, '<html>Not Found</html>'), null)
  assert.equal(capabilitiesFromResponse(404, ''), null)
  assert.equal(capabilitiesFromResponse(403, '{"error":{"code":"session_required"}}'), null)
  assert.equal(capabilitiesFromResponse(200, '{}'), null)
  assert.equal(capabilitiesFromResponse(200, 'not json'), null)
  assert.deepEqual(capabilitiesFromResponse(200, JSON.stringify({ voice: offer })), offer)
  assert.throws(() => capabilitiesFromResponse(502, '<html>Bad Gateway</html>'), /HTTP 502/)
})
