import assert from 'node:assert/strict'
import { test } from 'node:test'

import { offerForOrigin, parseVoiceCapabilities } from './contract.ts'
import {
  dictationChoices,
  MUSE_TERMS_VERSION,
  museTermsStep,
  parseDictationOffer,
  parseMuseTerms,
} from './dictation-offer.ts'
import { voiceToTextFailure, voiceToTextProvider } from './voice-to-text.ts'

const offer = {
  version: 1,
  call: [],
  keys: ['openai', 'elevenlabs', 'meta'],
  realtime: [],
  tts: [],
  stt: ['openai'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const ok = (provider: string) => ({
  provider,
  last4: 'WXYZ',
  status: 'ok' as const,
  checkedAt: '2026-12-05T12:00:00.000Z',
})

test('the new server adds its dictation providers in their own field, after the first ones', () => {
  const voice = parseVoiceCapabilities({
    voice: {
      ...offer,
      dictation: { providers: ['deepgram', 'elevenlabs', 'meta'], museTerms: MUSE_TERMS_VERSION },
    },
  })

  assert.deepEqual(voice?.dictation, {
    providers: ['deepgram', 'elevenlabs', 'meta'],
    museTerms: MUSE_TERMS_VERSION,
  })
  assert.deepEqual(voice?.keys, ['openai', 'elevenlabs', 'meta'])
  assert.deepEqual(dictationChoices(voice), ['openai', 'deepgram', 'elevenlabs', 'meta'])
})

test('an older server, without the field, keeps dictation exactly as it was', () => {
  const voice = parseVoiceCapabilities({ voice: offer })

  assert.equal(voice && 'dictation' in voice, false)
  assert.deepEqual(dictationChoices(voice), ['openai'])
  assert.equal(voiceToTextProvider('deepgram', voice, [ok('deepgram') as never]), null)
})

test('a newer server: unknown names are dropped and Muse never shows without its notice', () => {
  assert.deepEqual(parseDictationOffer({ providers: ['acme', 'deepgram'], extra: true }), {
    providers: ['deepgram'],
  })
  assert.deepEqual(parseDictationOffer({ providers: ['meta', 'elevenlabs'] }), {
    providers: ['elevenlabs'],
  })
  assert.equal(parseDictationOffer({ providers: ['acme'] }), undefined)
  assert.equal(parseDictationOffer({ providers: 'deepgram' }), undefined)
  assert.equal(parseDictationOffer(null), undefined)
})

test('on a plain HTTP server the added providers are gone too', () => {
  const voice = parseVoiceCapabilities({
    voice: { ...offer, dictation: { providers: ['deepgram'] } },
  })
  const unsafe = offerForOrigin('http://example.com', voice)

  assert.equal(unsafe?.insecureServer, true)
  assert.deepEqual(dictationChoices(unsafe), [])
})

test('Deepgram dictates with the key saved for transcription; a pick without a working key waits', () => {
  const voice = parseVoiceCapabilities({
    voice: { ...offer, dictation: { providers: ['deepgram', 'elevenlabs'] } },
  })

  assert.equal(voiceToTextProvider('deepgram', voice, [ok('deepgram') as never]), 'deepgram')
  assert.equal(voiceToTextProvider('elevenlabs', voice, [ok('deepgram') as never]), null)
  assert.equal(voiceToTextProvider(null, voice, [ok('elevenlabs') as never]), 'elevenlabs')
})

test('each new refusal reads as its own sentence, never the provider text', () => {
  for (const code of [
    'voice_provider_no_credit',
    'voice_provider_timeout',
    'voice_recording_too_long',
    'voice_dictation_provider_unavailable',
    'voice_muse_terms_required',
  ])
    assert.equal(typeof voiceToTextFailure(code, null), 'string')
})

test('only the notice whose text this app shows can be accepted here', () => {
  assert.equal(MUSE_TERMS_VERSION, 2)
  assert.equal(museTermsStep({ version: MUSE_TERMS_VERSION, accepted: false }), 'ask')
  assert.equal(museTermsStep({ version: MUSE_TERMS_VERSION, accepted: true }), 'ready')
  assert.equal(museTermsStep({ version: MUSE_TERMS_VERSION + 1, accepted: true }), 'upgrade')
})

test('an acceptance of the first notice never counts, even from a server that still asks for it', () => {
  assert.equal(museTermsStep({ version: 1, accepted: true }), 'server')
  assert.equal(museTermsStep({ version: 1, accepted: false }), 'server')
  assert.deepEqual(parseMuseTerms({ version: 1, accepted: 'yes' }), { version: 1, accepted: false })
  assert.throws(() => parseMuseTerms({ accepted: true }))
})
