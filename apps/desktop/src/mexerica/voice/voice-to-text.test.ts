import assert from 'node:assert/strict'
import { test } from 'node:test'

import { capabilitiesFromResponse } from './contract.ts'
import {
  currentVoiceToTextAccount,
  voiceToTextFailure,
  voiceToTextHeld,
  voiceToTextLost,
  voiceToTextProvider,
} from './voice-to-text.ts'

import type { VoiceCapabilities, VoiceKey } from './contract.ts'

const voice: VoiceCapabilities = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: ['openai', 'google'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const key = (provider: VoiceKey['provider'], status: VoiceKey['status'] = 'ok'): VoiceKey => ({
  provider,
  last4: 'WXYZ',
  status,
  checkedAt: '2026-12-05T12:00:00.000Z',
})

test('a render without the Desktop bridge does not resolve a voice account', () => {
  assert.equal(currentVoiceToTextAccount('signed-in-user'), null)
})

test('dictation goes to the chosen provider while the server offers it and the key works', () => {
  assert.equal(voiceToTextProvider('openai', voice, [key('openai')]), 'openai')
  assert.equal(voiceToTextProvider('google', voice, [key('openai'), key('google')]), 'google')
})

test('until the person picks, a saved key that works is used, in the offer order', () => {
  assert.equal(voiceToTextProvider(null, voice, [key('google'), key('openai')]), 'openai')
  assert.equal(
    voiceToTextProvider(null, voice, [key('openai', 'invalid'), key('google')]),
    'google',
  )
})

test('a provider the person picked is never swapped: dictation is refused until they pick again', () => {
  assert.equal(
    voiceToTextProvider('openai', voice, [key('openai', 'invalid'), key('google')]),
    null,
  )
  assert.equal(voiceToTextLost('openai', voice, [key('openai', 'invalid'), key('google')]), true)
  assert.equal(voiceToTextProvider('xai', voice, [key('xai'), key('google')]), null)
  assert.equal(voiceToTextLost('xai', voice, [key('xai'), key('google')]), true)
  assert.equal(voiceToTextLost('openai', voice, undefined), true)
  assert.equal(voiceToTextLost('openai', voice, [key('openai')]), false)
  assert.equal(voiceToTextLost(null, voice, [key('openai', 'invalid')]), false)
  assert.equal(voiceToTextLost('server', voice, []), false)
  assert.equal(voiceToTextLost('openai', null, []), true)
  assert.equal(voiceToTextLost('openai', { ...voice, stt: [] }, [key('openai')]), true)
  assert.equal(
    voiceToTextFailure('voice_key_lost', voice),
    'The voice key you chose is not working. Change it in Settings > Voice.',
  )
})

test('standard dictation picked, or no usable key, keeps the server’s own dictation', () => {
  assert.equal(voiceToTextProvider('server', voice, [key('openai')]), null)
  assert.equal(voiceToTextProvider(null, voice, [key('xai')]), null)
  assert.equal(voiceToTextProvider(null, voice, [key('openai', 'invalid')]), null)
  assert.equal(voiceToTextProvider('openai', voice, undefined), null)
  assert.equal(voiceToTextProvider('openai', null, [key('openai')]), null)
  assert.equal(voiceToTextProvider(null, { ...voice, stt: [] }, [key('openai')]), null)
})

test('a failed take says what to do, by its code only', () => {
  assert.equal(
    voiceToTextFailure('voice_unavailable', voice),
    'Add a voice key in Settings > Voice to use the microphone.',
  )
  assert.equal(voiceToTextFailure('voice_unavailable', null), null)
  assert.equal(voiceToTextFailure('voice_unavailable', { ...voice, stt: [] }), null)
  assert.equal(
    voiceToTextFailure('voice_key_invalid', voice),
    'Your voice key stopped working. Check it in Settings > Voice.',
  )
  assert.equal(
    voiceToTextFailure('recording_too_large', null),
    'The recording is too long to transcribe.',
  )
  // No answer, or one that is not the server's: a message in the app's language, never the raw one.
  assert.equal(voiceToTextFailure('voice_offline', voice), 'Could not reach the server. Try again.')
  assert.equal(
    voiceToTextFailure('voice_unreachable', null),
    'Could not reach the server. Try again.',
  )
  assert.equal(voiceToTextFailure(undefined, voice), null)
})

test('a take is held, with nothing sent, while a picked provider cannot be confirmed', () => {
  assert.equal(voiceToTextHeld('openai', null, undefined, true), 'voice_provider_unreachable')
  assert.equal(
    voiceToTextHeld('openai', voice, [key('openai', 'invalid')], false),
    'voice_key_lost',
  )
  assert.equal(voiceToTextHeld('openai', voice, [key('openai')], false), null)
  assert.equal(voiceToTextHeld('openai', null, undefined, false), 'voice_key_lost')
  assert.equal(voiceToTextHeld(null, null, undefined, true), null)
  assert.equal(voiceToTextHeld('server', null, undefined, true), null)
})

test('a picked provider sends nothing without a valid offer for it: {}, empty stt, 403 or 404', () => {
  const limits = '"limits":{"maxCallSeconds":1800,"silenceSeconds":60}'
  const answers: [number, string][] = [
    [200, '{}'],
    [200, `{"voice":{"version":1,"stt":[],${limits}}}`],
    [403, '{"error":{"code":"session_required"}}'],
    [404, '<html>Not Found</html>'],
  ]

  for (const [status, body] of answers) {
    const offer = capabilitiesFromResponse(status, body)

    assert.equal(voiceToTextProvider('google', offer, [key('google')]), null)
    assert.equal(voiceToTextHeld('google', offer, [key('google')], false), 'voice_key_lost')
    assert.equal(voiceToTextHeld(null, offer, [key('google')], false), null)
    assert.equal(voiceToTextHeld('server', offer, [key('google')], false), null)
  }
})
