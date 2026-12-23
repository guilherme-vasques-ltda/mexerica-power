import assert from 'node:assert/strict'
import { test } from 'node:test'

import { capabilitiesFromResponse, parseVoiceCapabilities } from './contract.ts'
import { liveCallProviders, pickedProvider } from './realtime-contract.ts'
import {
  GEMINI_TERMS_VERSION,
  geminiBotStep,
  geminiTermsStep,
  parseGeminiBot,
  parseGeminiTerms,
  parseOpenedCall,
  parseRelayOffer,
  parseRelayText,
  relayWire,
} from './relay-contract.ts'

const base = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: ['openai'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
/** The relay part exactly as the server's capabilities.ts writes it. */
const serverRelay = {
  protocol: 1,
  providers: ['openai', 'google'],
  audio: ['pcm16-24k'],
  maxCallSeconds: 1800,
  silenceChoices: [30, 60, 120, 300],
  geminiTerms: 1,
}
const okKeys = [
  { provider: 'openai' as const, last4: 'abcd', status: 'ok' as const, checkedAt: null },
  { provider: 'google' as const, last4: 'efgh', status: 'ok' as const, checkedAt: null },
]

test('a server without the relay (the main of today, or the flag off) shows no call button', () => {
  const offer = capabilitiesFromResponse(200, JSON.stringify({ voice: base }))

  assert.equal(offer?.relay, undefined)
  assert.deepEqual(liveCallProviders(offer, okKeys), [])
})

test('the relay the server announces is read whole, and the call button shows', () => {
  const offer = parseVoiceCapabilities({ voice: { ...base, relay: serverRelay } })

  assert.deepEqual(offer?.relay, {
    protocol: 1,
    providers: ['openai', 'google'],
    maxCallSeconds: 1800,
    silenceChoices: [30, 60, 120, 300],
    geminiTerms: 1,
  })
  assert.deepEqual(liveCallProviders(offer, okKeys), ['openai', 'google'])
})

test('a relay this app cannot speak is dropped, and the rest of the offer stays', () => {
  for (const relay of [
    { ...serverRelay, protocol: 2 },
    { ...serverRelay, audio: ['g711'] },
    { ...serverRelay, providers: ['xai'] },
    { ...serverRelay, maxCallSeconds: 0 },
    'yes',
  ])
    assert.equal(parseRelayOffer(relay), undefined)
  // Fields a newer server adds within version 1 are ignored.
  assert.deepEqual(parseRelayOffer({ ...serverRelay, silenceChoices: [30, 45], video: true }), {
    protocol: 1,
    providers: ['openai', 'google'],
    maxCallSeconds: 1800,
    silenceChoices: [30],
    geminiTerms: 1,
  })
  const offer = parseVoiceCapabilities({ voice: { ...base, relay: { protocol: 9 } } })

  assert.equal(offer?.relay, undefined)
  assert.deepEqual(offer?.stt, ['openai'])
})

test('every server message of protocol 1 is read; one this app does not know is ignored', () => {
  const read = (message: unknown) => parseRelayText(JSON.stringify(message))

  assert.deepEqual(read({ type: 'phase', name: 'live' }), { type: 'phase', name: 'live' })
  assert.deepEqual(read({ type: 'audio', seq: 7 }), { type: 'audio', seq: 7 })
  assert.deepEqual(read({ type: 'flush', seq: 7 }), { type: 'flush', seq: 7 })
  assert.deepEqual(read({ type: 'ping', n: 2 }), { type: 'ping', n: 2 })
  assert.deepEqual(read({ type: 'card', id: 'c', canAllowByVoice: true }), {
    type: 'card',
    id: 'c',
    canAllowByVoice: true,
  })
  assert.deepEqual(read({ type: 'ending', reason: 'limit', inSeconds: 60 }), {
    type: 'ending',
    reason: 'limit',
    inSeconds: 60,
  })
  assert.deepEqual(read({ type: 'ended', reason: 'consent' }), { type: 'ended', reason: 'consent' })
  assert.deepEqual(read({ type: 'pace', value: 'slow', applied: true }), {
    type: 'pace',
    value: 'slow',
    applied: true,
  })
  assert.deepEqual(read({ type: 'pace', value: 'fast' }), {
    type: 'pace',
    value: 'fast',
    applied: false,
  })
  assert.equal(read({ type: 'pace', value: '1.5x', applied: true }), undefined)
  assert.equal(read({ type: 'notice', code: 'something' }), undefined)
  assert.equal(read({ type: 'subtitle', text: 'hi' }), undefined)
  assert.equal(read({ type: 'phase', name: 'dancing' }), undefined)
  assert.equal(parseRelayText('null'), undefined)
})

test('the pace of a call is read only from a server that offers it', () => {
  const ready = { type: 'ready', protocol: 1, audio: 'pcm16-24k', limits: { maxCallSeconds: 1800 } }
  const read = (message: unknown) => parseRelayText(JSON.stringify(message))

  assert.deepEqual(read(ready), { type: 'ready', maxCallSeconds: 1800 })
  assert.deepEqual(read({ ...ready, pace: 'slow' }), {
    type: 'ready',
    maxCallSeconds: 1800,
    pace: 'slow',
  })
  assert.deepEqual(read({ ...ready, pace: 'warp' }), { type: 'ready', maxCallSeconds: 1800 })
})

test('what this app sends matches the server allowlist exactly', () => {
  assert.equal(
    relayWire({ type: 'pace', value: 'slow', text: 'x' }),
    '{"type":"pace","value":"slow"}',
  )
  assert.equal(relayWire({ type: 'pace', value: 'as I say' }), undefined)
  assert.equal(relayWire({ type: 'hangup', why: 'x' }), '{"type":"hangup"}')
  assert.equal(relayWire({ type: 'mute', on: 'yes' }), undefined)
  assert.equal(relayWire({ type: 'pong', n: 1 }), undefined)
  assert.equal(relayWire({ type: 'audio', pcm: new Uint8Array(8194) }), undefined)
  assert.equal(relayWire({ type: 'audio', pcm: new Uint8Array(0) }), undefined)
})

test('an opened call needs this protocol and audio; Google terms need a version', () => {
  assert.deepEqual(
    parseOpenedCall({ call: { id: 'a-1', protocol: 1, audio: 'pcm16-24k', limits: {} } }),
    { id: 'a-1' },
  )
  assert.equal(
    parseOpenedCall({ call: { id: '../x', protocol: 1, audio: 'pcm16-24k' } }),
    undefined,
  )
  assert.equal(parseOpenedCall({ call: { id: 'a', protocol: 2, audio: 'pcm16-24k' } }), undefined)
  assert.deepEqual(parseGeminiTerms({ version: 1, accepted: true }), { version: 1, accepted: true })
  assert.throws(() => parseGeminiTerms({ accepted: true }))
})

test('Gemini is offered only when the server asks for its terms, even if Gemini was the pick', () => {
  const { geminiTerms: _dropped, ...oldRelay } = serverRelay
  const old = parseVoiceCapabilities({ voice: { ...base, relay: oldRelay } })
  const providers = liveCallProviders(old, okKeys)

  assert.deepEqual(old?.relay?.providers, ['openai'])
  assert.deepEqual(providers, ['openai'])
  assert.equal(pickedProvider(providers, { provider: 'google' }), 'openai')

  const fresh = parseVoiceCapabilities({ voice: { ...base, relay: serverRelay } })
  const both = liveCallProviders(fresh, okKeys)

  assert.deepEqual(both, ['openai', 'google'])
  assert.equal(pickedProvider(both, { provider: 'google' }), 'google')
  assert.equal(
    parseVoiceCapabilities({ voice: { ...base, relay: { ...oldRelay, providers: ['google'] } } })
      ?.relay,
    undefined,
  )
})

test('only the terms whose text this app shows are accepted; newer ones ask for an update', () => {
  assert.equal(GEMINI_TERMS_VERSION, 1)
  assert.equal(geminiTermsStep({ version: 1, accepted: true }), 'call')
  assert.equal(geminiTermsStep({ version: 1, accepted: false }), 'ask')
  assert.equal(geminiTermsStep({ version: 2, accepted: false }), 'upgrade')
  assert.equal(geminiTermsStep({ version: 2, accepted: true }), 'upgrade')
})

test('the choice to let a Gemini call reach the Bot is asked once, at the version this app shows', () => {
  assert.equal(parseRelayOffer({ ...serverRelay, geminiBot: 1 })?.geminiBot, 1)
  assert.equal(parseRelayOffer(serverRelay)?.geminiBot, undefined)
  assert.equal(parseRelayOffer({ ...serverRelay, geminiBot: 'yes' })?.geminiBot, undefined)
  assert.equal(geminiBotStep({ version: 1, decided: false, allowed: false }), 'ask')
  assert.equal(geminiBotStep({ version: 1, decided: true, allowed: false }), 'call')
  assert.equal(geminiBotStep({ version: 1, decided: true, allowed: true }), 'call')
  // A choice whose text this app cannot show is never asked: the call only talks.
  assert.equal(geminiBotStep({ version: 2, decided: false, allowed: false }), 'call')
})

test("the server's answer about that choice is read strictly: only a decided yes allows", () => {
  assert.deepEqual(parseGeminiBot({ version: 1, decided: true, allowed: true }), {
    version: 1,
    decided: true,
    allowed: true,
  })
  assert.deepEqual(parseGeminiBot({ version: 1, allowed: true }), {
    version: 1,
    decided: false,
    allowed: false,
  })
  assert.deepEqual(parseGeminiBot({ version: 1, decided: true, allowed: 'yes' }), {
    version: 1,
    decided: true,
    allowed: false,
  })
  assert.throws(() => parseGeminiBot({ decided: true, allowed: true }))
  assert.throws(() => parseGeminiBot(null))
})

test('a voice service that could not be reached again has its own end; a newer code reads as a plain end', () => {
  assert.deepEqual(parseRelayText('{"type":"ended","reason":"lost"}'), {
    type: 'ended',
    reason: 'lost',
  })
  assert.deepEqual(parseRelayText('{"type":"ended","reason":"from-the-future"}'), {
    type: 'ended',
    reason: 'other',
  })
})
